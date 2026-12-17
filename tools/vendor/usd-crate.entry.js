// OpenUSD binary layers ("crate", .usdc): three.js's USDCParser (three.js r187
// examples/jsm/loaders/usd/USDCParser.js, MIT, copied unmodified into tools/vendor/three-usd/). No three.js
// dependency, so the USD parse worker (editor/renderers/usd/worker.js) imports it on its own.
export { USDCParser } from './three-usd/USDCParser.js'
