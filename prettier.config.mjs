// prettier.config.js
import prettierConfig from '@templ-project/prettier';

// Preserve shared options while letting each supported file type select its parser.
const config = { ...prettierConfig };
delete config.parser;

export default config;
