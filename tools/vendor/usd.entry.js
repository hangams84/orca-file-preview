// OpenUSD (.usd .usda .usdc .usdz) for the USD preview (editor/renderers/usd.ts): three.js's USD composer
// (three.js r187 examples/jsm/loaders/usd/USDComposer.js, MIT, copied unmodified into tools/vendor/three-usd/),
// which builds a three.js scene from parsed layer specs. `three` resolves to the plugin's own vendor/three.js
// (tools/build-vendor.mjs keeps it external), so the classes are shared and `instanceof` works across bundles.
export { USDComposer, SpecType } from './three-usd/USDComposer.js'
