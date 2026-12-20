// @ts-check
'use strict';

const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');

/** @type {import('webpack').Configuration} */
const extensionConfig = {
  target: 'node',
  mode: 'none',

  entry: './src/extension.ts',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'extension.js',
    libraryTarget: 'commonjs2',
  },

  externals: {
    vscode: 'commonjs vscode',
    '@lancedb/lancedb': 'commonjs @lancedb/lancedb',
  },

  resolve: {
    extensions: ['.ts', '.js'],
    alias: {
      '@services': path.resolve(__dirname, 'src/services'),
      '@storage': path.resolve(__dirname, 'src/storage'),
      '@utils': path.resolve(__dirname, 'src/utils'),
      '@commands': path.resolve(__dirname, 'src/commands'),
      '@webview': path.resolve(__dirname, 'src/webview'),
    },
  },

  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [{ loader: 'ts-loader' }],
      },
    ],
  },

  plugins: [
    new CopyPlugin({
      patterns: [
        {
          from: 'src/webview/media',
          to: 'webview/media',
        },
      ],
    }),
  ],

  devtool: 'nosources-source-map',
  infrastructureLogging: {
    level: 'log',
  },
};

module.exports = [extensionConfig];
