// Entorno común de las pruebas en navegador: dónde está la compilación, Playwright y el navegador.
// Preparación: node construir.mjs · cd pruebas && npm ci
// Variables opcionales: HTMLCAD_TRABAJO (carpeta de compilación), PLAYWRIGHT_DIR (otra carpeta con playwright-core
// instalado) y NAVEGADOR (ejecutable de Chrome, Brave u otro Chromium; si no, se usa el que se encuentre).
const { createRequire } = require('module');
const fs = require('fs');
const path = require('path');

const TRABAJO = process.env.HTMLCAD_TRABAJO || path.join(__dirname, '..', 'compilacion');
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || __dirname, 'x.js'))('playwright-core');

const win = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
  .flatMap((p) => [path.join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(p, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]);
const otros = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/brave-browser'];
const NAVEGADOR = process.env.NAVEGADOR || [...win, ...otros].find((f) => fs.existsSync(f));
if (!NAVEGADOR) throw new Error('No se encuentra Chrome, Brave ni Edge: indica su ejecutable en la variable NAVEGADOR.');

module.exports = { TRABAJO, NAVEGADOR, chromium };
