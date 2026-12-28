const { Jimp } = require('jimp');
const fs = require('fs');
const path = require('path');

async function generateIcons() {
  const sourcePath = path.join(__dirname, '../src/assets/images/salarypilot_icon_1798490524378.jpg');
  const iconsDir = path.join(__dirname, '../src-tauri/icons');
  
  if (!fs.existsSync(iconsDir)) {
    fs.mkdirSync(iconsDir, { recursive: true });
  }

  console.log('Loading source image from', sourcePath);
  const image = await Jimp.read(sourcePath);

  // 512x512 icon.png
  const icon512 = image.clone().resize({ w: 512, h: 512 });
  const iconPngPath = path.join(iconsDir, 'icon.png');
  await icon512.write(iconPngPath);
  console.log('Generated icon.png (512x512)');

  // 128x128.png
  const icon128 = image.clone().resize({ w: 128, h: 128 });
  const icon128Path = path.join(iconsDir, '128x128.png');
  await icon128.write(icon128Path);
  console.log('Generated 128x128.png');

  // 32x32.png
  const icon32 = image.clone().resize({ w: 32, h: 32 });
  const icon32Path = path.join(iconsDir, '32x32.png');
  await icon32.write(icon32Path);
  console.log('Generated 32x32.png');

  // icon.ico
  const icon256 = image.clone().resize({ w: 256, h: 256 });
  const iconIcoPath = path.join(iconsDir, 'icon.ico');
  await icon256.write(iconIcoPath);
  console.log('Generated icon.ico');

  // Verify file signatures
  for (const p of [iconPngPath, icon128Path, icon32Path, iconIcoPath]) {
    const buf = fs.readFileSync(p);
    const sig = buf.subarray(0, 4).toString('hex');
    console.log(`File ${path.basename(p)} signature: 0x${sig}`);
  }
}

generateIcons().catch(err => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
