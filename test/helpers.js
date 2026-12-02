'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FIX = path.join(__dirname, 'fixtures');
const readFixture = (rel) => fs.readFileSync(path.join(FIX, rel), 'utf8');
const loadFixture = (rel) => JSON.parse(readFixture(rel));

module.exports = { readFixture, loadFixture };
