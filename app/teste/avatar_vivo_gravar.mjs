// Grava vídeo 8-10 s da demo AvatarVivo + 3 PNG em instantes diferentes.
// Uso: node teste/avatar_vivo_gravar.mjs
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir, rename } from 'node:fs/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoPath = path.resolve(__dirname, 'avatar_vivo_demo.html');
const outDir = process.env.KOEMA_PRINTS || path.resolve(__dirname, '../../work/koema_claude8/prints_onda16_G');
const videoPath = path.join(outDir, 'avatar_vivo.webm');

const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader'],
});
const context = await browser.newContext({
    recordVideo: { dir: outDir, size: { width: 1280, height: 900 } },
    viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
await page.goto(`file://${demoPath}`, { waitUntil: 'networkidle' });

// Aguarda texturas carregarem
await page.waitForTimeout(2000);

// PNG 1: estado parado
await page.screenshot({ path: path.join(outDir, 'avatar_vivo_01_parado.png') });

// Troca para trabalhando
await page.evaluate(() => window.__avatarVivoDemo?.setState('trabalhando'));
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, 'avatar_vivo_02_trabalhando.png') });

// Troca para esperando
await page.evaluate(() => window.__avatarVivoDemo?.setState('esperando'));
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, 'avatar_vivo_03_esperando.png') });

// Troca para dormindo e espera até completar ~10s total
await page.evaluate(() => window.__avatarVivoDemo?.setState('encerrado'));
await page.waitForTimeout(3000);

// Lê FPS
const fps = await page.evaluate(() => window.__avatarVivoDemo?.getFPS() ?? 0);
console.log(`FPS medido: ${fps}`);

await context.close();
await browser.close();

// Renomeia o vídeo gravado para o nome esperado
const files = await readdir(outDir);
const webm = files.find(f => f.endsWith('.webm') && f !== 'avatar_vivo.webm');
if (webm) {
    await rename(path.join(outDir, webm), videoPath);
    console.log(`Vídeo salvo: ${videoPath}`);
} else {
    console.log('AVISO: nenhum .webm encontrado para renomear');
}
console.log('PNGs salvos em:', outDir);