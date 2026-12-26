'use strict';
// Yalnız e2e/ klasörü: `npm test` zincirindeki dosyalar Playwright ile çalıştırılmaz
const { defineConfig } = require('playwright/test');

module.exports = defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  workers: 1, // pencereler aynı ekranı paylaşır
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: 'list'
});
