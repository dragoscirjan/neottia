import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { LeaseContentionError, PathSafetyError, RepositoryStoreConfigError, ResourceLimitError } from './errors.js';
import { emitFilesystemFault, emitLeaseFault } from './internal/fault-injection.js';
import {
  assertSafeRegular,
  captureDirectories,
  ensurePrivateDirectory,
  fstatSync,
  hasCode,
  lstatSync,
  readRegularFile,
  readRegularFileWithIdentity,
  revalidateDirectories,
  sameIdentity,
  syncDirectory,
  syncFileDescriptor,
} from './internal/filesystem.js';
import {
  createRepositoryLease,
  getLeaseState,
  getRootState,
  type LeaseState,
  type ManagedRoot,
  type RepositoryLease,
} from './internal/model.js';
import {
  assertPlatformFilesystem,
  platformRenameNoReplace,
  requireRepositoryPlatformBackend,
} from './internal/platform-backend.js';

/** Abort and absolute wall-clock deadline controls accepted by async operations. */
export interface OperationControl {
  readonly signal?: AbortSignal;
  /** Absolute Unix epoch milliseconds. */
  readonly deadline?: number;
}

/** Lease acquisition controls. */
export interface RepositoryLeaseOptions extends OperationControl {
  readonly staleMs?: number;
  readonly pollMs?: number;
  /** Compatibility bound used only when no explicit deadline is supplied. */
  readonly waitMs?: number;
}

interface OwnerMetadata {
  readonly version: 1;
  readonly token: string;
  readonly pid: number;
  readonly acquiredAt: string;
  readonly hostname: string;
  readonly hostId: string;
  readonly runtime: string;
  readonly processStart?: string;
}

interface VerifiedOwner {
  readonly metadata: OwnerMetadata;
  readonly identity: Stats;
}

const authorityContext = new AsyncLocalStorage<ReadonlyMap<string, LeaseState>>();
const authorityQueueTails = new Map<string, Promise<void>>();
const DEFAULT_STALE_MS = 60_000;
const DEFAULT_POLL_MS = 20;
const DEFAULT_WAIT_MS = 10_000;
const MAX_LEASE_METADATA_BYTES = 4 * 1024;
const WINDOWS_RELEASE_RETRY_ATTEMPTS = 25;
const WINDOWS_RELEASE_RETRY_DELAY_MS = 10;

/** Holds the sole authority lease across awaited work and performs recovery first. */
export async function withRepositoryLease<T>(
  root: ManagedRoot,
  operation: (lease: RepositoryLease) => Promise<T>,
  options: RepositoryLeaseOptions = {},
): Promise<T> {
  const rootState = getRootState(root);
  if (rootState === undefined) throw new RepositoryStoreConfigError('Managed root is not a repository-store handle.');
  const inherited = authorityContext.getStore()?.get(rootState.authorityId);
  if (inherited?.active === true)
    throw new LeaseContentionError('Repository lease acquisition is non-reentrant.', 'LEASE_REENTRANT');
  checkControl(options);
  const staleMs = positiveInteger(options.staleMs ?? DEFAULT_STALE_MS, 'staleMs');
  const pollMs = positiveInteger(options.pollMs ?? DEFAULT_POLL_MS, 'pollMs');
  const explicitDeadline = options.deadline;
  const deadline = explicitDeadline ?? Date.now() + nonnegativeInteger(options.waitMs ?? DEFAULT_WAIT_MS, 'waitMs');
  const turn = enqueueAuthority(rootState.authorityId);
  try {
    await waitForAuthorityTurn(turn.predecessor, deadline, explicitDeadline !== undefined, options.signal);
  } catch (error: unknown) {
    // Keep the cancelled slot in FIFO order, but do not make its caller wait.
    void turn.predecessor.finally(turn.release);
    throw error;
  }

  const controlRoot = join(rootState.authorityRoot, '.neottia', 'repository-store');
  let acquired = false;
  let lockIdentity: Stats | undefined;
  let ownerIdentity: Stats | undefined;
  let leaseState: LeaseState | undefined;
  let lockPath = '';
  let lockKind: 'directory' | 'file' = 'directory';
  let token = '';
  try {
    checkAcquisitionControl(deadline, explicitDeadline !== undefined, options.signal);
    ensurePrivateDirectory(controlRoot);
    // Every successful acquisition must later remove its claim and lease.
    // Prove that exact native cleanup is available before creating either.
    const cleanupBackend = requireRepositoryPlatformBackend();
    assertPlatformFilesystem(cleanupBackend, controlRoot);
    lockKind = cleanupBackend.leaseArtifact;
    const hostId = ensureHostId(controlRoot);
    lockPath = join(controlRoot, 'authority.lease');
    const claimPath = join(controlRoot, 'authority.claim');
    token = randomBytes(32).toString('hex');
    while (!acquired) {
      checkAcquisitionControl(deadline, explicitDeadline !== undefined, options.signal);
      if (lockKind === 'file') {
        if (!acquireClaim(lockPath, controlRoot, token, hostId)) {
          if (tryReclaimFileLease(lockPath, controlRoot, hostId, staleMs)) continue;
          await waitForLeasePoll(pollMs, deadline, explicitDeadline !== undefined, options.signal);
          continue;
        }
        emitLeaseFault('lease-directory-created');
        const owner = readOwner(lockPath);
        if (owner.metadata.token !== token)
          throw new LeaseContentionError('Repository file lease ownership changed.', 'LEASE_OWNER_UNKNOWN');
        lockIdentity = owner.identity;
        ownerIdentity = owner.identity;
        emitLeaseFault('lease-owner-written');
        emitLeaseFault('lease-claim-removed');
        acquired = true;
        continue;
      }
      if (!acquireClaim(claimPath, controlRoot, token, hostId)) {
        if (tryReclaimClaim(claimPath, lockPath, controlRoot, hostId, staleMs)) continue;
        await waitForLeasePoll(pollMs, deadline, explicitDeadline !== undefined, options.signal);
        continue;
      }
      let initializingLock: Stats | undefined;
      let claimOwnershipUncertain = false;
      try {
        try {
          mkdirSync(lockPath, { mode: 0o700 });
          initializingLock = lstatSync(lockPath);
          emitLeaseFault('lease-directory-created');
        } catch (error: unknown) {
          if (!hasCode(error, 'EEXIST')) throw error;
          if (tryReclaimLockedLease(lockPath, controlRoot, hostId, staleMs)) continue;
          await waitForLeasePoll(pollMs, deadline, explicitDeadline !== undefined, options.signal);
          continue;
        }
        ownerIdentity = writeOwner(lockPath, ownerMetadata(token, hostId));
        emitLeaseFault('lease-owner-written');
        lockIdentity = lstatSync(lockPath);
        if (!lockIdentity.isDirectory() || lockIdentity.isSymbolicLink())
          throw new PathSafetyError('Unsafe repository lease path.');
        const ownerPath = join(lockPath, 'owner.json');
        const ownerAtPath = lstatSync(ownerPath);
        assertSafeRegular(ownerAtPath, ownerPath);
        if (!sameLeaseIdentity(ownerIdentity, ownerAtPath))
          throw new PathSafetyError('Repository lease owner changed during initialization.', 'IDENTITY_CHANGED');
        syncDirectory(controlRoot);
        if (!removeOwnedClaim(claimPath, token)) {
          claimOwnershipUncertain = true;
          await releaseOwnedLease(lockPath, controlRoot, token, lockIdentity, ownerIdentity, lockKind);
          throw new LeaseContentionError('Repository initialization claim ownership changed.', 'LEASE_OWNER_UNKNOWN');
        }
        emitLeaseFault('lease-claim-removed');
        acquired = true;
      } catch (error: unknown) {
        if (!acquired && initializingLock !== undefined)
          cleanupOwnedInitialization(lockPath, controlRoot, token, initializingLock);
        throw error;
      } finally {
        if (!acquired && !claimOwnershipUncertain) removeOwnedClaim(claimPath, token);
      }
    }

    if (lockIdentity === undefined || ownerIdentity === undefined)
      throw new LeaseContentionError('Repository lease identity was not initialized.', 'LEASE_OWNER_UNKNOWN');
    const acquiredState: LeaseState = {
      authorityId: rootState.authorityId,
      token,
      lockPath,
      lockKind,
      lockIdentity,
      ownerIdentity,
      pendingOperations: new Set(),
      active: true,
    };
    leaseState = acquiredState;
    const lease = createRepositoryLease(rootState.authorityRoot, acquiredState);
    const context = new Map(authorityContext.getStore() ?? []);
    context.set(rootState.authorityId, acquiredState);
    return await authorityContext.run(context, async () => {
      // A static import avoids a lease/recovery initialization cycle.
      const { recoverCanonicalTransactions } = await import('./transaction/recovery.js');
      await recoverCanonicalTransactions(root, lease, options);
      return operation(lease);
    });
  } finally {
    if (leaseState !== undefined) {
      // Fire-and-forget cache calls remain part of the lease until their
      // identity validation settles, so another owner cannot overlap them.
      while (leaseState.pendingOperations.size > 0) await Promise.allSettled([...leaseState.pendingOperations]);
      leaseState.active = false;
    }
    if (acquired && lockIdentity !== undefined && ownerIdentity !== undefined)
      await releaseOwnedLease(lockPath, controlRoot, token, lockIdentity, ownerIdentity, lockKind);
    turn.release();
  }
}

/** Validates that a live lease belongs to the supplied managed root. */
export function assertLiveLease(root: ManagedRoot, lease: RepositoryLease): void {
  const rootState = getRootState(root);
  const leaseState = getLeaseState(lease);
  if (rootState === undefined || leaseState === undefined || rootState.authorityId !== leaseState.authorityId)
    throw new RepositoryStoreConfigError('Lease and managed root have different authorities.', 'AUTHORITY_MISMATCH');
  if (!leaseState.active) throw new LeaseContentionError('Repository lease is no longer active.', 'LEASE_BUSY');
  if (
    !ownedLeaseIdentityMatches(
      leaseState.lockPath,
      leaseState.token,
      leaseState.lockIdentity,
      leaseState.ownerIdentity,
      leaseState.lockKind,
    )
  ) {
    leaseState.active = false;
    throw new LeaseContentionError('Repository lease ownership changed.', 'LEASE_OWNER_UNKNOWN');
  }
}

/** Retains authority until one already-started asynchronous operation settles. */
export function trackLeaseOperation<T>(lease: RepositoryLease, operation: Promise<T>): Promise<T> {
  // Attach rejection handling immediately even when a caller intentionally
  // does not await the operation; the original promise still rejects normally.
  void operation.catch(() => undefined);
  const state = getLeaseState(lease);
  if (state === undefined || !state.active)
    throw new LeaseContentionError('Repository lease is no longer active.', 'LEASE_BUSY');
  state.pendingOperations.add(operation);
  void operation.finally(() => state.pendingOperations.delete(operation)).catch(() => undefined);
  return operation;
}

/** Throws a structured cancellation/deadline error before I/O phases. */
export function checkControl(control: OperationControl): void {
  if (control.signal?.aborted) throw new LeaseContentionError('Repository operation was aborted.', 'ABORTED');
  if (control.deadline !== undefined && Date.now() >= control.deadline)
    throw new LeaseContentionError('Repository operation deadline was exceeded.', 'DEADLINE_EXCEEDED');
}

function writeOwner(directory: string, owner: OwnerMetadata): Stats {
  const identity = writeOwnerFile(join(directory, 'owner.json'), owner);
  syncDirectory(directory);
  return identity;
}

function writeOwnerFile(path: string, owner: OwnerMetadata): Stats {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600);
    writeFileSync(descriptor, `${JSON.stringify(owner)}\n`);
    syncFileDescriptor(descriptor, path);
    return fstatSync(descriptor);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function ownerMetadata(token: string, hostId: string): OwnerMetadata {
  const processStart = readProcessStart(process.pid);
  return {
    version: 1,
    token,
    pid: process.pid,
    acquiredAt: new Date().toISOString(),
    hostname: hostname(),
    hostId,
    runtime: typeof Bun === 'undefined' ? `node:${process.version}` : `bun:${Bun.version}`,
    ...(processStart === undefined ? {} : { processStart }),
  };
}

// Declaring only the runtime marker avoids a build-time dependency on Bun types.
declare const Bun: undefined | { readonly version: string };

function ensureHostId(controlRoot: string): string {
  const path = join(controlRoot, 'host-id');
  try {
    return readHostId(path, controlRoot);
  } catch (error: unknown) {
    if (!hasCode(error, 'ENOENT')) throw error;
  }
  const value = randomBytes(32).toString('hex');
  const candidate = join(controlRoot, `.host-id-${randomBytes(16).toString('hex')}.tmp`);
  let descriptor: number | undefined;
  try {
    descriptor = openSync(candidate, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600);
    writeFileSync(descriptor, `${value}\n`);
    syncFileDescriptor(descriptor, candidate);
    closeSync(descriptor);
    descriptor = undefined;
    platformRenameNoReplace(requireRepositoryPlatformBackend(), candidate, path);
    syncDirectory(controlRoot);
    return value;
  } catch (error: unknown) {
    if (!hasCode(error, 'EEXIST')) throw error;
    return ensureHostId(controlRoot);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(candidate, { force: true });
  }
}

/** Reads a host ID and finalizes only its recognized interrupted hard-link move. */
function readHostId(path: string, controlRoot: string): string {
  const identity = lstatSync(path);
  if (identity.isSymbolicLink() || !identity.isFile())
    throw new PathSafetyError('Repository host-id has an unsafe identity.', 'UNSAFE_LINK');
  if (identity.nlink !== 1 && identity.nlink !== 2)
    throw new PathSafetyError('Repository host-id has an unsafe hard-link count.', 'UNSAFE_HARD_LINK');
  if (identity.nlink === 2) {
    const prefix = '.host-id-';
    const peers = readdirSync(controlRoot).filter((name) => {
      if (!name.startsWith(prefix) || !name.endsWith('.tmp')) return false;
      const token = name.slice(prefix.length, -'.tmp'.length);
      if (!/^[0-9a-f]{32}$/u.test(token)) return false;
      try {
        const peer = lstatSync(join(controlRoot, name));
        return peer.isFile() && !peer.isSymbolicLink() && sameIdentity(identity, peer);
      } catch (error: unknown) {
        if (hasCode(error, 'ENOENT')) return false;
        throw error;
      }
    });
    if (peers.length === 1) {
      rmSync(join(controlRoot, peers[0] as string));
      syncDirectory(controlRoot);
    } else {
      const stabilized = lstatSync(path);
      if (stabilized.nlink !== 1 || !sameIdentity(identity, stabilized))
        throw new PathSafetyError('Repository host-id hard link is not package-owned.', 'UNSAFE_HARD_LINK');
    }
  }
  const value = new TextDecoder().decode(readRegularFile(path, MAX_LEASE_METADATA_BYTES)).trim();
  if (!/^[0-9a-f]{64}$/u.test(value)) throw new PathSafetyError('Repository host-id is malformed.');
  return value;
}

/** Reclaims the complete regular-file lease used when directory no-replace moves are unavailable. */
function tryReclaimFileLease(lockPath: string, controlRoot: string, hostId: string, staleMs: number): boolean {
  const controlDirectories = captureDirectories(controlRoot);
  try {
    const preliminary = lstatSync(lockPath);
    assertPreliminaryFileLeaseIdentity(preliminary);
    const verifiedOwner = readOwner(lockPath, true, true);
    if (!sameIdentity(preliminary, verifiedOwner.identity))
      throw new LeaseContentionError('File lease identity changed before owner verification.', 'LEASE_OWNER_UNKNOWN');
    if (Date.now() - verifiedOwner.identity.mtimeMs < staleMs) return false;
    if (!conclusivelyDead(verifiedOwner.metadata, hostId)) return false;
    normalizeInterruptedClaimLink(lockPath, controlRoot, true, verifiedOwner.metadata.token);
    const normalizedOwner = readOwner(lockPath);
    if (
      !sameIdentity(preliminary, normalizedOwner.identity) ||
      normalizedOwner.metadata.token !== verifiedOwner.metadata.token
    )
      throw new LeaseContentionError('File lease owner changed during reclamation.', 'LEASE_OWNER_UNKNOWN');
    const quarantine = `${lockPath}.release-${normalizedOwner.metadata.token}`;
    const expected: ReleaseExpectation = {
      kind: 'file',
      identity: normalizedOwner.identity,
      token: normalizedOwner.metadata.token,
    };
    if (!quarantineNoReplace(lockPath, quarantine)) return false;
    const moved = readOwner(quarantine);
    if (
      !sameIdentity(normalizedOwner.identity, moved.identity) ||
      moved.metadata.token !== normalizedOwner.metadata.token
    ) {
      restoreQuarantinedLease(quarantine, lockPath, expected, {
        kind: 'file',
        identity: moved.identity,
        token: moved.metadata.token,
      });
      return false;
    }
    rmSync(quarantine);
    syncDirectory(controlRoot);
    return true;
  } catch (error: unknown) {
    if (hasCode(error, 'ENOENT') || (error instanceof PathSafetyError && error.code === 'IDENTITY_CHANGED'))
      return exactPathWasReleased(lockPath, controlDirectories, error, false);
    if (error instanceof PathSafetyError || error instanceof ResourceLimitError) throw error;
    return false;
  }
}

function tryReclaimLockedLease(lockPath: string, controlRoot: string, hostId: string, staleMs: number): boolean {
  const controlDirectories = captureDirectories(controlRoot);
  try {
    const ownerPath = join(lockPath, 'owner.json');
    const verifiedOwner = readOwner(ownerPath);
    const owner = verifiedOwner.metadata;
    const lockStat = lstatSync(lockPath);
    const ownerStat = verifiedOwner.identity;
    const releaseExpectation: ReleaseExpectation = {
      kind: 'directory',
      identity: lockStat,
      ownerIdentity: ownerStat,
      token: owner.token,
    };
    if (!lockStat.isDirectory() || lockStat.isSymbolicLink())
      throw new PathSafetyError('Unsafe repository lease path.');
    if (Date.now() - lockStat.mtimeMs < staleMs || !conclusivelyDead(owner, hostId)) return false;
    const quarantine = `${lockPath}.release-${owner.token}`;
    if (!quarantineNoReplace(lockPath, quarantine)) return false;
    const quarantinedOwnerPath = join(quarantine, 'owner.json');
    const movedOwner = readOwner(quarantinedOwnerPath);
    const movedLock = lstatSync(quarantine);
    if (
      !sameIdentity(lockStat, movedLock) ||
      !sameLeaseIdentity(ownerStat, movedOwner.identity) ||
      movedOwner.metadata.token !== owner.token
    ) {
      restoreQuarantinedLease(quarantine, lockPath, releaseExpectation, {
        kind: 'directory',
        identity: movedLock,
        ownerIdentity: movedOwner.identity,
        token: movedOwner.metadata.token,
      });
      throw new LeaseContentionError('Stale lease identity changed during reclamation.', 'LEASE_OWNER_UNKNOWN');
    }
    if (!removeVerifiedOwnerFile(quarantinedOwnerPath, movedOwner)) {
      restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
      return false;
    }
    rmdirSync(quarantine);
    syncDirectory(controlRoot);
    return true;
  } catch (error: unknown) {
    if (hasCode(error, 'ENOENT') || (error instanceof PathSafetyError && error.code === 'IDENTITY_CHANGED'))
      return exactPathWasReleased(lockPath, controlDirectories, error);
    if (error instanceof PathSafetyError || error instanceof ResourceLimitError) throw error;
    return false;
  }
}

/** Proves exact release without accepting ancestor rebinding or path replacement. */
function exactPathWasReleased(
  path: string,
  controlDirectories: ReturnType<typeof captureDirectories>,
  originalError: unknown,
  failOnExistingIdentityChange = true,
): boolean {
  revalidateDirectories(controlDirectories);
  try {
    lstatSync(path);
  } catch (inspectionError: unknown) {
    if (hasCode(inspectionError, 'ENOENT')) {
      revalidateDirectories(controlDirectories);
      return true;
    }
    if (originalError instanceof PathSafetyError) throw originalError;
    throw inspectionError;
  }
  if (failOnExistingIdentityChange && originalError instanceof PathSafetyError) throw originalError;
  return false;
}

/** Publishes complete claim metadata atomically, eliminating ownerless claims. */
function acquireClaim(claimPath: string, controlRoot: string, token: string, hostId: string): boolean {
  const staging = `${claimPath}.prepare-${token}`;
  try {
    writeOwnerFile(staging, ownerMetadata(token, hostId));
    // A hard link is an atomic create-if-absent claim on the same filesystem.
    linkSync(staging, claimPath);
    emitLeaseFault('claim-published');
    rmSync(staging);
    syncDirectory(controlRoot);
    emitLeaseFault('claim-finalized');
    return true;
  } catch (error: unknown) {
    try {
      rmSync(staging);
    } catch {
      // Preserve an uncertain staging file; it never blocks acquisition.
    }
    if (hasCode(error, 'EEXIST')) return false;
    throw error;
  }
}

/** Reclaims a stale claim only when same-host owner death is conclusive. */
function tryReclaimClaim(
  claimPath: string,
  lockPath: string,
  controlRoot: string,
  hostId: string,
  staleMs: number,
): boolean {
  const controlDirectories = captureDirectories(controlRoot);
  try {
    const preliminary = lstatSync(claimPath);
    assertPreliminaryClaimIdentity(preliminary);
    const verifiedOwner = readOwner(claimPath, true);
    if (!sameIdentity(preliminary, verifiedOwner.identity))
      throw new LeaseContentionError('Claim identity changed before owner verification.', 'LEASE_OWNER_UNKNOWN');
    if (Date.now() - verifiedOwner.identity.mtimeMs < staleMs) return false;
    const owner = verifiedOwner.metadata;
    if (!conclusivelyDead(owner, hostId)) return false;
    emitFilesystemFault('after-stale-claim-owner-verified', claimPath);
    normalizeInterruptedClaimLink(claimPath, controlRoot);
    const normalizedOwner = readOwner(claimPath);
    if (
      !sameIdentity(preliminary, normalizedOwner.identity) ||
      !sameIdentity(verifiedOwner.identity, normalizedOwner.identity) ||
      normalizedOwner.metadata.token !== owner.token
    )
      throw new LeaseContentionError('Claim owner changed during reclamation.', 'LEASE_OWNER_UNKNOWN');
    cleanupInterruptedInitialization(lockPath, controlRoot, owner, staleMs);
    const quarantine = `${claimPath}.release-${owner.token}`;
    const releaseExpectation: ReleaseExpectation = {
      kind: 'file',
      identity: normalizedOwner.identity,
      token: owner.token,
    };
    if (!quarantineNoReplace(claimPath, quarantine)) return false;
    const moved = readOwner(quarantine);
    if (!sameIdentity(normalizedOwner.identity, moved.identity) || moved.metadata.token !== owner.token) {
      restoreQuarantinedLease(quarantine, claimPath, releaseExpectation, {
        kind: 'file',
        identity: moved.identity,
        token: moved.metadata.token,
      });
      return false;
    }
    rmSync(quarantine);
    syncDirectory(controlRoot);
    return true;
  } catch (error: unknown) {
    if (hasCode(error, 'ENOENT') || (error instanceof PathSafetyError && error.code === 'IDENTITY_CHANGED'))
      // A new contender claim can replace a released claim before inspection.
      // Preserve it as contention; unsafe persistent links still fail above.
      return exactPathWasReleased(claimPath, controlDirectories, error, false);
    if (error instanceof PathSafetyError || error instanceof ResourceLimitError) throw error;
    // Missing/malformed ownership is unknown and therefore remains locked.
    return false;
  }
}

/** Validates an initial regular-file lease identity before owner verification. */
export function assertPreliminaryFileLeaseIdentity(identity: Stats): void {
  if (identity.isSymbolicLink() || !identity.isFile())
    throw new PathSafetyError('Unsafe repository file lease.', 'UNSAFE_HARD_LINK');
  if (identity.nlink === 0)
    throw new PathSafetyError('Repository file lease was released before owner verification.', 'IDENTITY_CHANGED');
  if (identity.nlink !== 1 && identity.nlink !== 2)
    throw new PathSafetyError('Unsafe repository file lease.', 'UNSAFE_HARD_LINK');
}

/** Validates an initial claim identity before any owner bytes are opened. */
export function assertPreliminaryClaimIdentity(identity: Stats): void {
  if (identity.isSymbolicLink()) throw new PathSafetyError('Unsafe repository claim symbolic link.', 'UNSAFE_LINK');
  if (!identity.isFile()) throw new PathSafetyError('Unsafe repository claim artifact.', 'UNSAFE_HARD_LINK');
  if (identity.nlink === 0)
    throw new PathSafetyError('Repository claim was released before owner verification.', 'IDENTITY_CHANGED');
  if (identity.nlink !== 1 && identity.nlink !== 2)
    throw new PathSafetyError('Unsafe repository claim artifact.', 'UNSAFE_HARD_LINK');
}

/** Removes only an empty lock left by the conclusively dead claim owner. */
function cleanupInterruptedInitialization(
  lockPath: string,
  controlRoot: string,
  owner: OwnerMetadata,
  staleMs: number,
): void {
  let lockStat: Stats;
  try {
    lockStat = lstatSync(lockPath);
  } catch (error: unknown) {
    if (hasCode(error, 'ENOENT')) return;
    throw error;
  }
  if (!lockStat.isDirectory() || lockStat.isSymbolicLink())
    throw new PathSafetyError('Unsafe incomplete repository lease path.');
  if (Date.now() - lockStat.mtimeMs < staleMs) return;
  try {
    readOwner(join(lockPath, 'owner.json'));
    return;
  } catch (error: unknown) {
    if (!hasCode(error, 'ENOENT')) return;
  }
  if (readdirSync(lockPath).length !== 0) return;
  const quarantine = `${lockPath}.release-${owner.token}`;
  const releaseExpectation: ReleaseExpectation = { kind: 'directory', identity: lockStat, token: owner.token };
  if (!quarantineNoReplace(lockPath, quarantine)) return;
  const quarantined = lstatSync(quarantine);
  if (!sameIdentity(lockStat, quarantined) || readdirSync(quarantine).length !== 0) {
    restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
    throw new LeaseContentionError('Incomplete lease identity changed during reclamation.', 'LEASE_OWNER_UNKNOWN');
  }
  rmdirSync(quarantine);
  syncDirectory(controlRoot);
}

/** Cleans an initialization failure while this process still owns its claim. */
function cleanupOwnedInitialization(lockPath: string, controlRoot: string, token: string, expectedLock: Stats): void {
  const quarantine = `${lockPath}.release-${token}`;
  let releaseExpectation: ReleaseExpectation = { kind: 'directory', identity: expectedLock, token };
  let restorationSafe = false;
  try {
    const current = lstatSync(lockPath);
    if (!current.isDirectory() || current.isSymbolicLink() || !sameIdentity(expectedLock, current)) return;
    const currentEntries = readdirSync(lockPath);
    if (currentEntries.some((entry) => entry !== 'owner.json')) return;
    if (currentEntries.includes('owner.json')) {
      const owner = readOwner(join(lockPath, 'owner.json'));
      if (owner.metadata.token !== token) return;
      releaseExpectation = { ...releaseExpectation, ownerIdentity: owner.identity };
    }
    if (!quarantineNoReplace(lockPath, quarantine)) return;
    restorationSafe = true;
    const moved = lstatSync(quarantine);
    if (!sameIdentity(expectedLock, moved)) {
      restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
      return;
    }
    const entries = readdirSync(quarantine);
    if (entries.some((entry) => entry !== 'owner.json')) {
      restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
      return;
    }
    if (entries.includes('owner.json')) {
      const ownerPath = join(quarantine, 'owner.json');
      const owner = readOwner(ownerPath);
      if (
        owner.metadata.token !== token ||
        releaseExpectation.ownerIdentity === undefined ||
        !sameIdentity(owner.identity, releaseExpectation.ownerIdentity) ||
        !removeVerifiedOwnerFile(ownerPath, owner)
      ) {
        restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
        return;
      }
      restorationSafe = false;
    }
    rmdirSync(quarantine);
    syncDirectory(controlRoot);
  } catch {
    if (restorationSafe) restoreQuarantinedLease(quarantine, lockPath, releaseExpectation);
  }
}

/** Completes cleanup after a crash during package-owned hard-link publication. */
function normalizeInterruptedClaimLink(
  claimPath: string,
  controlRoot: string,
  allowReleasePeer = false,
  expectedToken?: string,
): void {
  const claim = lstatSync(claimPath);
  if (!claim.isFile() || claim.isSymbolicLink() || claim.nlink === 1) return;
  if (claim.nlink !== 2) throw new PathSafetyError('Unsafe repository claim hard-link count.', 'UNSAFE_HARD_LINK');
  const base = basename(claimPath);
  const prefixes = [`${base}.prepare-`, ...(allowReleasePeer ? [`${base}.release-`] : [])];
  const candidates = readdirSync(dirname(claimPath)).flatMap((name) => {
    const prefix = prefixes.find((candidate) => name.startsWith(candidate));
    if (prefix === undefined) return [];
    return [{ name, token: name.slice(prefix.length) }];
  });
  const matching = candidates.filter(({ name, token }) => {
    if (!/^[0-9a-f-]{32,64}$/u.test(token) || (expectedToken !== undefined && token !== expectedToken)) return false;
    const stat = lstatSync(join(dirname(claimPath), name));
    return stat.isFile() && !stat.isSymbolicLink() && sameIdentity(claim, stat);
  });
  if (matching.length !== 1) {
    // The publishing owner may have removed the staging link after our first
    // stat. A now-single-linked claim is already in its valid final state.
    const current = lstatSync(claimPath);
    if (current.nlink === 1 && sameIdentity(claim, current)) return;
    throw new PathSafetyError('Repository claim hard link is not package-owned.');
  }
  rmSync(join(dirname(claimPath), (matching[0] as { readonly name: string }).name));
  syncDirectory(controlRoot);
}

function conclusivelyDead(owner: OwnerMetadata, hostId: string): boolean {
  if (owner.hostname !== hostname() || owner.hostId !== hostId) return false;
  const currentStart = readProcessStart(owner.pid);
  if (owner.processStart !== undefined && currentStart !== undefined && owner.processStart !== currentStart)
    return true;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (error: unknown) {
    return hasCode(error, 'ESRCH');
  }
}

function readProcessStart(pid: number): string | undefined {
  if (process.platform !== 'linux') return undefined;
  try {
    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').trim().split(/\s+/u);
    return fields[21];
  } catch {
    return undefined;
  }
}

function readOwner(
  path: string,
  allowInterruptedClaimLink = false,
  allowInterruptedReleaseLink = false,
): VerifiedOwner {
  const initialIdentity = allowInterruptedClaimLink ? lstatSync(path) : undefined;
  const stagingPeer = allowInterruptedClaimLink
    ? interruptedClaimPeer(path, initialIdentity, allowInterruptedReleaseLink)
    : undefined;
  if (initialIdentity !== undefined) emitFilesystemFault('lease-owner-peer-observed', path);
  let file: ReturnType<typeof readRegularFileWithIdentity>;
  try {
    file = readRegularFileWithIdentity(path, MAX_LEASE_METADATA_BYTES, {
      allowedLinkCounts: allowInterruptedClaimLink ? [1, 2] : [1],
      unlinkedAsIdentityChange: true,
    });
  } catch (error: unknown) {
    const recoverableReadRace =
      error instanceof PathSafetyError && (error.code === 'IDENTITY_CHANGED' || error.code === 'UNSAFE_HARD_LINK');
    if (initialIdentity === undefined || !recoverableReadRace) throw error;
    // A claim owner can unlink the path while this contender still holds an
    // open descriptor. Preserve persistent unsafe links, but classify an
    // absent or replaced claim as the normal contention race handled by the caller.
    let stabilized: Stats;
    try {
      stabilized = lstatSync(path);
    } catch (stabilizationError: unknown) {
      // The read raced a full release; classify it through the same
      // contention contract instead of leaking a raw ENOENT.
      if (hasCode(stabilizationError, 'ENOENT'))
        throw new PathSafetyError('Interrupted claim was released during owner verification.', 'IDENTITY_CHANGED');
      throw stabilizationError;
    }
    if (stabilized.isSymbolicLink() || !stabilized.isFile()) throw error;
    if (!sameIdentity(initialIdentity, stabilized))
      throw new PathSafetyError('Interrupted claim identity changed during owner verification.', 'IDENTITY_CHANGED');
    if (stabilized.nlink !== 1) throw error;
    // Retry only the legitimate staging-link finalization transition.
    file = readRegularFileWithIdentity(path, MAX_LEASE_METADATA_BYTES, {
      unlinkedAsIdentityChange: true,
    });
  }
  // A peer captured from the previous claim cannot authenticate its replacement's metadata.
  if (initialIdentity !== undefined && !sameIdentity(initialIdentity, file.identity))
    throw new PathSafetyError('Interrupted claim identity changed before owner read.', 'IDENTITY_CHANGED');
  const owner = JSON.parse(new TextDecoder().decode(file.bytes)) as Partial<OwnerMetadata>;
  if (
    owner.version !== 1 ||
    typeof owner.token !== 'string' ||
    !/^[0-9a-f-]{32,64}$/u.test(owner.token) ||
    !Number.isSafeInteger(owner.pid) ||
    typeof owner.acquiredAt !== 'string' ||
    typeof owner.hostname !== 'string' ||
    typeof owner.hostId !== 'string' ||
    typeof owner.runtime !== 'string'
  )
    throw new Error('Malformed lease owner.');
  const finalIdentity = allowInterruptedClaimLink ? lstatSync(path) : undefined;
  if (finalIdentity !== undefined && !sameIdentity(file.identity, finalIdentity))
    throw new PathSafetyError('Interrupted claim identity changed after owner verification.', 'IDENTITY_CHANGED');
  const finalStagingPeer =
    allowInterruptedClaimLink && finalIdentity !== undefined
      ? interruptedClaimPeer(path, finalIdentity, allowInterruptedReleaseLink)
      : undefined;
  if ([stagingPeer, finalStagingPeer].some((peer) => peer !== undefined && owner.token !== peer.token))
    throw new PathSafetyError('Interrupted claim token does not match its package-owned staging link.');
  return { metadata: owner as OwnerMetadata, identity: file.identity };
}

/** Returns the sole package-owned peer for an interrupted hard-link move. */
export function interruptedClaimPeer(
  path: string,
  observed?: Stats,
  allowReleasePeer = false,
): { readonly token: string } | undefined {
  const stat = observed ?? lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile())
    throw new PathSafetyError('Unsafe interrupted repository claim.', 'UNSAFE_HARD_LINK');
  if (stat.nlink === 0)
    throw new PathSafetyError('Interrupted claim was released before peer verification.', 'IDENTITY_CHANGED');
  if (stat.nlink !== 1 && stat.nlink !== 2)
    throw new PathSafetyError('Unsafe interrupted repository claim.', 'UNSAFE_HARD_LINK');
  if (stat.nlink === 1) return undefined;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const peers = matchingInterruptedClaimPeers(path, stat, allowReleasePeer);
    if (peers.length === 1) return peers[0];

    // Publication finalization and release can replace one recognized peer
    // with another while the inode remains double-linked. Recheck a bounded
    // number of complete directory snapshots, but never accept an unknown link.
    let stabilized: Stats;
    try {
      stabilized = lstatSync(path);
    } catch (stabilizationError: unknown) {
      if (hasCode(stabilizationError, 'ENOENT'))
        throw new PathSafetyError('Interrupted claim was released during peer verification.', 'IDENTITY_CHANGED');
      throw stabilizationError;
    }
    if (stabilized.isSymbolicLink() || !stabilized.isFile())
      throw new PathSafetyError('Interrupted claim path became unsafe during peer verification.', 'UNSAFE_HARD_LINK');
    if (!sameIdentity(stat, stabilized))
      throw new PathSafetyError('Interrupted claim identity changed during peer verification.', 'IDENTITY_CHANGED');
    if (stabilized.nlink === 1) return undefined;
    if (stabilized.nlink !== 2) break;
  }
  throw new PathSafetyError('Interrupted claim hard link is not package-owned.', 'UNSAFE_HARD_LINK');
}

function matchingInterruptedClaimPeers(
  path: string,
  identity: Stats,
  allowReleasePeer: boolean,
): Array<{ readonly token: string }> {
  const base = basename(path);
  const prefixes = [`${base}.prepare-`, ...(allowReleasePeer ? [`${base}.release-`] : [])];
  return readdirSync(dirname(path)).flatMap((name) => {
    const prefix = prefixes.find((candidate) => name.startsWith(candidate));
    if (prefix === undefined) return [];
    const token = name.slice(prefix.length);
    if (!/^[0-9a-f-]{32,64}$/u.test(token)) return [];
    try {
      const peer = lstatSync(join(dirname(path), name));
      return peer.isFile() && !peer.isSymbolicLink() && sameIdentity(identity, peer) ? [{ token }] : [];
    } catch (error: unknown) {
      if (hasCode(error, 'ENOENT')) return [];
      throw error;
    }
  });
}

async function releaseOwnedLease(
  lockPath: string,
  controlRoot: string,
  token: string,
  lockIdentity: Stats,
  ownerIdentity: Stats,
  lockKind: 'directory' | 'file',
): Promise<void> {
  if (lockKind === 'file') {
    await releaseOwnedFileLease(lockPath, controlRoot, token, lockIdentity, ownerIdentity);
    return;
  }
  const releasePath = `${lockPath}.release-${token}`;
  const releaseExpectation: ReleaseExpectation = {
    kind: 'directory',
    identity: lockIdentity,
    ownerIdentity,
    token,
  };
  let restorationSafe = false;
  try {
    const currentLock = lstatSync(lockPath);
    const currentOwner = readOwner(join(lockPath, 'owner.json'));
    if (
      !currentLock.isDirectory() ||
      currentLock.isSymbolicLink() ||
      !sameLeaseIdentity(lockIdentity, currentLock) ||
      !sameLeaseIdentity(ownerIdentity, currentOwner.identity) ||
      currentOwner.metadata.token !== token
    )
      return;
    if (!(await quarantineOwnedRelease(lockPath, releasePath))) return;
    restorationSafe = true;
    const movedLock = lstatSync(releasePath);
    const movedOwnerPath = join(releasePath, 'owner.json');
    const movedOwner = readOwner(movedOwnerPath);
    if (
      !sameIdentity(lockIdentity, movedLock) ||
      !sameLeaseIdentity(ownerIdentity, movedOwner.identity) ||
      movedOwner.metadata.token !== token
    ) {
      restoreQuarantinedLease(releasePath, lockPath, releaseExpectation, {
        kind: 'directory',
        identity: movedLock,
        ownerIdentity: movedOwner.identity,
        token: movedOwner.metadata.token,
      });
      return;
    }
    if (!removeVerifiedOwnerFile(movedOwnerPath, movedOwner)) {
      restoreQuarantinedLease(releasePath, lockPath, releaseExpectation);
      return;
    }
    restorationSafe = false;
    rmdirSync(releasePath);
    syncDirectory(controlRoot);
  } catch {
    // Restore only while the complete captured lease still exists.
    if (restorationSafe) restoreQuarantinedLease(releasePath, lockPath, releaseExpectation);
  }
}

/** Releases only the regular-file authority lease captured at acquisition. */
async function releaseOwnedFileLease(
  lockPath: string,
  controlRoot: string,
  token: string,
  lockIdentity: Stats,
  ownerIdentity: Stats,
): Promise<void> {
  const releasePath = `${lockPath}.release-${token}`;
  const expected: ReleaseExpectation = { kind: 'file', identity: lockIdentity, token };
  let restorationSafe = false;
  try {
    const current = readOwner(lockPath);
    if (
      current.metadata.token !== token ||
      !sameIdentity(current.identity, lockIdentity) ||
      !sameIdentity(current.identity, ownerIdentity)
    )
      return;
    if (!(await quarantineOwnedRelease(lockPath, releasePath))) return;
    restorationSafe = true;
    const moved = readOwner(releasePath);
    if (moved.metadata.token !== token || !sameIdentity(moved.identity, lockIdentity)) {
      restoreQuarantinedLease(releasePath, lockPath, expected, {
        kind: 'file',
        identity: moved.identity,
        token: moved.metadata.token,
      });
      return;
    }
    rmSync(releasePath);
    restorationSafe = false;
    syncDirectory(controlRoot);
  } catch {
    if (restorationSafe) restoreQuarantinedLease(releasePath, lockPath, expected);
  }
}

export interface ReleaseExpectation {
  readonly kind: 'file' | 'directory';
  readonly identity: Stats;
  readonly token: string;
  readonly ownerIdentity?: Stats;
}

/** Restores only the captured quarantine identity, or removes it after a race. */
export function restoreQuarantinedLease(
  quarantine: string,
  lockPath: string,
  expected: ReleaseExpectation,
  movedFromLock?: ReleaseExpectation,
): void {
  const verification = `${quarantine}.restore-${randomBytes(16).toString('hex')}`;
  let staged = false;
  let preserveUnverified = false;
  let restorationExpectation: ReleaseExpectation | undefined;
  try {
    platformRenameNoReplace(requireRepositoryPlatformBackend(), quarantine, verification);
    staged = true;
    restorationExpectation = releaseArtifactMatches(verification, expected)
      ? expected
      : movedFromLock !== undefined && releaseArtifactMatches(verification, movedFromLock)
        ? movedFromLock
        : undefined;
    if (restorationExpectation === undefined) {
      preserveUnverified = true;
      return;
    }
    try {
      platformRenameNoReplace(requireRepositoryPlatformBackend(), verification, lockPath);
      staged = false;
    } catch (error: unknown) {
      if (!hasCode(error, 'EEXIST')) throw error;
      // A new owner must never be overwritten. Only package-owned release
      // identities may be removed; moved substitutions return to quarantine.
      if (restorationExpectation === expected) cleanupVerifiedReleaseArtifact(verification, expected, quarantine);
      return;
    }
    if (!releaseArtifactMatches(lockPath, restorationExpectation))
      throw new PathSafetyError('Restored repository lease identity changed.', 'IDENTITY_CHANGED');
  } catch {
    // Uncertain restoration state remains fail-closed for later inspection.
  } finally {
    if (staged) {
      try {
        if (
          preserveUnverified ||
          releaseArtifactMatches(verification, expected) ||
          (movedFromLock !== undefined && releaseArtifactMatches(verification, movedFromLock))
        )
          platformRenameNoReplace(requireRepositoryPlatformBackend(), verification, quarantine);
      } catch {
        // Preserve both identities if the original quarantine path reappeared.
      }
    }
  }
}

/** Checks a staged release artifact against its pre-quarantine identity. */
function releaseArtifactMatches(path: string, expected: ReleaseExpectation): boolean {
  try {
    const identity = lstatSync(path);
    if (!sameIdentity(identity, expected.identity) || identity.isSymbolicLink()) return false;
    if (expected.kind === 'file') {
      if (!identity.isFile()) return false;
      const owner = readOwner(path);
      return owner.metadata.token === expected.token && sameIdentity(owner.identity, expected.identity);
    }
    if (!identity.isDirectory()) return false;
    const entries = readdirSync(path);
    if (expected.ownerIdentity === undefined) return entries.length === 0;
    if (entries.length !== 1 || entries[0] !== 'owner.json') return false;
    const owner = readOwner(join(path, 'owner.json'));
    const finalEntries = readdirSync(path);
    return (
      owner.metadata.token === expected.token &&
      sameIdentity(owner.identity, expected.ownerIdentity) &&
      sameIdentity(lstatSync(path), expected.identity) &&
      finalEntries.length === 1 &&
      finalEntries[0] === 'owner.json'
    );
  } catch {
    return false;
  }
}

/** Performs one bounded expected-identity cleanup of a `.release-*` artifact. */
function cleanupVerifiedReleaseArtifact(path: string, expected: ReleaseExpectation, releasePath = path): void {
  const cleanup = `${path}.cleanup-${randomBytes(16).toString('hex')}`;
  let moved = false;
  let removed = false;
  try {
    const match = /\.release-([0-9a-f-]{32,64})$/u.exec(basename(releasePath));
    if (match?.[1] !== expected.token) return;
    platformRenameNoReplace(requireRepositoryPlatformBackend(), path, cleanup);
    moved = true;
    const identity = lstatSync(cleanup);
    if (!sameIdentity(identity, expected.identity) || identity.isSymbolicLink()) return;
    if (expected.kind === 'file') {
      if (!identity.isFile()) return;
      const owner = readOwner(cleanup);
      if (owner.metadata.token !== expected.token || !sameIdentity(owner.identity, expected.identity)) return;
      rmSync(cleanup);
      removed = true;
    } else {
      if (!identity.isDirectory()) return;
      const entries = readdirSync(cleanup);
      if (expected.ownerIdentity === undefined) {
        if (entries.length !== 0) return;
      } else {
        if (entries.length !== 1 || entries[0] !== 'owner.json') return;
        const ownerPath = join(cleanup, 'owner.json');
        const owner = readOwner(ownerPath);
        if (owner.metadata.token !== expected.token || !sameIdentity(owner.identity, expected.ownerIdentity)) return;
        rmSync(ownerPath);
      }
      if (!sameIdentity(lstatSync(cleanup), expected.identity) || readdirSync(cleanup).length !== 0) return;
      rmdirSync(cleanup);
      removed = true;
    }
    syncDirectory(dirname(path));
  } catch {
    // Uncertain or concurrently changed release artifacts remain fail-closed.
  } finally {
    if (moved && !removed) {
      try {
        platformRenameNoReplace(requireRepositoryPlatformBackend(), cleanup, path);
      } catch {
        // Preserve both identities if the original quarantine path reappeared.
      }
    }
  }
}

function removeOwnedClaim(path: string, token: string): boolean {
  try {
    const expected = readOwner(path);
    if (expected.metadata.token !== token) return false;
    const quarantine = `${path}.release-${token}`;
    const releaseExpectation: ReleaseExpectation = { kind: 'file', identity: expected.identity, token };
    if (!quarantineNoReplace(path, quarantine)) return false;
    const moved = readOwner(quarantine);
    if (moved.metadata.token !== token || !sameIdentity(expected.identity, moved.identity)) {
      restoreQuarantinedLease(quarantine, path, releaseExpectation, {
        kind: 'file',
        identity: moved.identity,
        token: moved.metadata.token,
      });
      return false;
    }
    rmSync(quarantine);
    return true;
  } catch {
    // A substituted claim and every uncertain quarantine are preserved.
    return false;
  }
}

function ownedLeaseIdentityMatches(
  lockPath: string,
  token: string,
  lockIdentity: Stats,
  ownerIdentity: Stats,
  lockKind: 'directory' | 'file',
): boolean {
  try {
    if (lockKind === 'file') {
      const currentOwner = readOwner(lockPath);
      return (
        currentOwner.metadata.token === token &&
        sameIdentity(lockIdentity, currentOwner.identity) &&
        sameIdentity(ownerIdentity, currentOwner.identity)
      );
    }
    const currentLock = lstatSync(lockPath);
    const currentOwner = readOwner(join(lockPath, 'owner.json'));
    return (
      currentLock.isDirectory() &&
      !currentLock.isSymbolicLink() &&
      sameLeaseIdentity(lockIdentity, currentLock) &&
      sameLeaseIdentity(ownerIdentity, currentOwner.identity) &&
      currentOwner.metadata.token === token
    );
  } catch {
    return false;
  }
}

function sameLeaseIdentity(left: Stats, right: Stats): boolean {
  return (
    sameIdentity(left, right) &&
    left.birthtimeMs === right.birthtimeMs &&
    left.ctimeMs === right.ctimeMs &&
    left.mtimeMs === right.mtimeMs
  );
}

function removeVerifiedOwnerFile(path: string, expected: VerifiedOwner): boolean {
  const quarantine = `${path}.release-${expected.metadata.token}`;
  if (!quarantineNoReplace(path, quarantine)) return false;
  try {
    const moved = readOwner(quarantine);
    const releaseExpectation: ReleaseExpectation = {
      kind: 'file',
      identity: expected.identity,
      token: expected.metadata.token,
    };
    if (moved.metadata.token !== expected.metadata.token || !sameIdentity(moved.identity, expected.identity)) {
      restoreQuarantinedLease(quarantine, path, releaseExpectation, {
        kind: 'file',
        identity: moved.identity,
        token: moved.metadata.token,
      });
      return false;
    }
    rmSync(quarantine);
    return true;
  } catch {
    restoreQuarantinedLease(quarantine, path, {
      kind: 'file',
      identity: expected.identity,
      token: expected.metadata.token,
    });
    return false;
  }
}

interface AuthorityTurn {
  readonly predecessor: Promise<void>;
  readonly release: () => void;
}

/** Adds one non-rejecting FIFO slot for an authority. */
function enqueueAuthority(authorityId: string): AuthorityTurn {
  const predecessor = authorityQueueTails.get(authorityId) ?? Promise.resolve();
  let releaseGate = (): void => undefined;
  const gate = new Promise<void>((resolveGate) => {
    releaseGate = resolveGate;
  });
  const tail = predecessor.then(() => gate);
  authorityQueueTails.set(authorityId, tail);
  let released = false;
  return {
    predecessor,
    release() {
      if (released) return;
      released = true;
      releaseGate();
      if (authorityQueueTails.get(authorityId) === tail) authorityQueueTails.delete(authorityId);
    },
  };
}

async function waitForAuthorityTurn(
  predecessor: Promise<void>,
  deadline: number,
  hasExplicitDeadline: boolean,
  signal?: AbortSignal,
): Promise<void> {
  checkAcquisitionControl(deadline, hasExplicitDeadline, signal);
  await new Promise<void>((resolveTurn, rejectTurn) => {
    let settled = false;
    const timer = setTimeout(timedOut, Math.max(0, deadline - Date.now()));
    const settle = (operation: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
      operation();
    };
    const aborted = (): void =>
      settle(() => rejectTurn(new LeaseContentionError('Repository operation was aborted.', 'ABORTED')));
    function timedOut(): void {
      settle(() => rejectTurn(acquisitionTimeout(hasExplicitDeadline)));
    }
    signal?.addEventListener('abort', aborted, { once: true });
    void predecessor.then(() => settle(resolveTurn));
  });
  checkAcquisitionControl(deadline, hasExplicitDeadline, signal);
}

async function waitForLeasePoll(
  pollMs: number,
  deadline: number,
  hasExplicitDeadline: boolean,
  signal?: AbortSignal,
): Promise<void> {
  checkAcquisitionControl(deadline, hasExplicitDeadline, signal);
  await interruptibleDelay(Math.min(pollMs, Math.max(1, deadline - Date.now())), signal);
  checkAcquisitionControl(deadline, hasExplicitDeadline, signal);
}

async function interruptibleDelay(ms: number, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolveDelay, rejectDelay) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      signal?.removeEventListener('abort', aborted);
      resolveDelay();
    }
    function aborted(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
      rejectDelay(new LeaseContentionError('Repository operation was aborted.', 'ABORTED'));
    }
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

function checkAcquisitionControl(deadline: number, hasExplicitDeadline: boolean, signal?: AbortSignal): void {
  if (signal?.aborted) throw new LeaseContentionError('Repository operation was aborted.', 'ABORTED');
  if (Date.now() >= deadline) throw acquisitionTimeout(hasExplicitDeadline);
}

function acquisitionTimeout(hasExplicitDeadline: boolean): LeaseContentionError {
  return hasExplicitDeadline
    ? new LeaseContentionError('Repository operation deadline was exceeded.', 'DEADLINE_EXCEEDED')
    : new LeaseContentionError('Repository authority lease is busy.', 'LEASE_BUSY');
}

async function quarantineOwnedRelease(source: string, destination: string): Promise<boolean> {
  const backend = requireRepositoryPlatformBackend();
  for (let attempt = 1; ; attempt += 1) {
    try {
      return quarantineNoReplace(source, destination);
    } catch (error: unknown) {
      const retryableWindowsSharingFailure =
        backend.platform === 'win32' && (hasCode(error, 'EBUSY') || hasCode(error, 'EACCES'));
      if (!retryableWindowsSharingFailure || attempt >= WINDOWS_RELEASE_RETRY_ATTEMPTS) throw error;
      // A contender can briefly hold an NTFS handle while it verifies the
      // current owner. Retry without weakening the no-replace or identity checks.
      await interruptibleDelay(WINDOWS_RELEASE_RETRY_DELAY_MS);
    }
  }
}

function quarantineNoReplace(source: string, destination: string): boolean {
  emitFilesystemFault('before-lease-artifact-quarantine', source);
  try {
    const backend = requireRepositoryPlatformBackend();
    assertPlatformFilesystem(backend, dirname(source));
    platformRenameNoReplace(backend, source, destination);
    return true;
  } catch (error: unknown) {
    if (hasCode(error, 'EEXIST') || hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new RepositoryStoreConfigError(`${name} must be a positive safe integer.`);
  return value;
}

function nonnegativeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RepositoryStoreConfigError(`${name} must be a nonnegative safe integer.`);
  return value;
}

export type { RepositoryLease } from './internal/model.js';
