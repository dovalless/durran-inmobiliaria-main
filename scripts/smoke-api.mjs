import { readdir, stat } from 'fs/promises';
import { join } from 'path';

async function smokeTest() {
  const dirs = ['api', 'lib/shared-handlers'];
  for (const dir of dirs) {
    const files = await readdir(dir);
    for (const file of files) {
      if (!file.endsWith('.ts')) continue;
      const path = join(dir, file);
      try {
        await import('../' + path.replace(/\\/g, '/'));
        console.log(`OK ${path}`);
      } catch (e) {
        console.log(`FALLA ${path}: ${e.message}`);
      }
    }
  }
}
smokeTest();
