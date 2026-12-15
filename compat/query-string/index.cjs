// fubon-neo 2.2.2 calls require("query-string").stringifyUrl().
// Keep that CommonJS interface while using the maintained ESM implementation.
// Remove this adapter when the SDK supports the modern export directly.
module.exports = require("query-string-esm").default;
