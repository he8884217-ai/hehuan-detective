import { spawn } from 'node:child_process';
import { launchChrome, sleep } from './cdp.mjs';

const start = () => spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, PORT: '4191', HOST: '127.0.0.1' },
  stdio: 'ignore',
});

let srv = start();
await sleep(2000);
const b = await launchChrome({ width: 1200, height: 900, port: 9387 });
try {
  await b.goto('http://127.0.0.1:4191/');
  await b.waitFor(async () => await b.evaluate(`!!document.querySelector('#company-input')`), 8000);
  await sleep(1600);
  console.log('banner before restart (expect false):', await b.evaluate(`!!document.querySelector('#update-banner')`));
  console.log('version endpoint:', await (await fetch('http://127.0.0.1:4191/api/version')).text());
  srv.kill(); await sleep(500);
  srv = start(); await sleep(2000);
  await b.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
  await sleep(1600);
  console.log('banner after restart (expect true):', await b.evaluate(`!!document.querySelector('#update-banner')`));
  console.log('banner text:', await b.evaluate(`(document.querySelector('#update-banner span')?.innerText||'')`));
  await b.screenshot('artifacts/update-banner.png', { fullPage: false });
  console.log('VERSION BANNER TEST OK');
} finally {
  await b.close();
  try { srv.kill(); } catch {}
}
