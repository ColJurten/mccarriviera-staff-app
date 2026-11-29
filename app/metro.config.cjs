/* global require, module, __dirname */
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
const sharedSource =
  path.resolve(__dirname, '../packages/shared/src') + path.sep;
// Shared schemas use NodeNext .js specifiers; Metro consumes their TS source.
config.resolver.resolveRequest = (context, name, platform) => {
  const sourceName =
    context.originModulePath.startsWith(sharedSource) &&
    name.startsWith('.') &&
    name.endsWith('.js')
      ? name.slice(0, -3)
      : name;
  return context.resolveRequest(context, sourceName, platform);
};
module.exports = config;
