/**
 * script untuk pemrosesan data GeoJSON.
 * jalankan tiap tahap secara berurutan:
 * 
 * sebelum menjalankan tahap download, pastikan links.json sudah ada.
 * cara membuat links.json:
 *   1. buka https://rkurniawan.blog/2025/05/01/unduh-file-geojson-batas-administrasi-pemekaran-38-provinsi-indonesia/
 *   2. buka devtools (F12) -> tab Console
 *   3. jalankan script berikut:
 *
 *        const cols = Array.from(document.querySelector('table').children[0].children);
 *        cols.shift();
 *        const results = cols.map(col => {
 *            const rows = Array.from(col.children);
 *            return {
 *                provinsi: rows[1].innerText,
 *                kabupaten: rows[2].innerText,
 *                link: rows[3].children[0].href,
 *            };
 *        });
 *        const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' });
 *        const a = document.createElement('a');
 *        a.href = URL.createObjectURL(blob);
 *        a.download = 'links.json';
 *        a.click();
 *
 *   4. unduh dan simpan file tersebut di folder yang sama dengan script ini.
 *   5. jalankan script dengan perintah `node scripts/process.js` dan ikuti instruksi yg tersedia
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import unzipper from 'unzipper';
import truncate from '@turf/truncate';
import bbox from '@turf/bbox';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Konfigurasi path
// ---------------------------------------------------------------------------

const LINKS_FILE = path.join(__dirname, 'links.json');
const RAW_DIR = path.join(__dirname, 'raw'); // hasil download & ekstrak
const DATA_DIR = path.join(__dirname, 'data'); // hasil merge per kabupaten
const GEOJSON_DIR = path.join(__dirname, 'geojson'); // hasil akhir (reduce + index)

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readLinks() {
    if (!fs.existsSync(LINKS_FILE)) {
        console.error('links.json tidak ditemukan. lihat instruksi di bagian atas file ini.');
        process.exit(1);
    }

    return JSON.parse(fs.readFileSync(LINKS_FILE, 'utf-8'));
}

function toFileName(provinsi, kabupaten) {
    const normalize = (s) => s.toLowerCase().replace(/\s+/g, '_');
    return `${normalize(provinsi)}_${normalize(kabupaten)}`;
}

// ---------------------------------------------------------------------------
// 1. Download
// ---------------------------------------------------------------------------

async function download() {
    const links = readLinks();
    ensureDir(RAW_DIR);

    const CONCURRENCY = 5;

    const queue = links.filter(({ provinsi, kabupaten }) => {
        const filePath = path.join(RAW_DIR, provinsi, `${kabupaten}.zip`);

        if (fs.existsSync(filePath)) {
            console.log(`SKIP   ${provinsi} - ${kabupaten}`);
            return false;
        }

        return true;
    });

    async function downloadOne({ provinsi, kabupaten, link }) {
        const dir = path.join(RAW_DIR, provinsi);
        const filePath = path.join(dir, `${kabupaten}.zip`);

        ensureDir(dir);

        try {
            const resp = await fetch(link);

            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

            const buffer = await resp.arrayBuffer();
            fs.writeFileSync(filePath, Buffer.from(buffer));

            console.log(`OK     ${provinsi} - ${kabupaten}`);
        } catch (e) {
            console.error(`GAGAL  ${provinsi} - ${kabupaten}: ${e.message}`);
        }
    }

    // jalankan maksimal CONCURRENCY download secara bersamaan
    for (let i = 0; i < queue.length; i += CONCURRENCY) {
        const batch = queue.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map(downloadOne));
    }

    console.log('Download selesai.');
}

// ---------------------------------------------------------------------------
// 2. Extract & clean up
// ---------------------------------------------------------------------------

async function extract() {
    const links = readLinks();

    for (const { provinsi, kabupaten } of links) {
        const dir = path.join(RAW_DIR, provinsi);
        const zipPath = path.join(dir, `${kabupaten}.zip`);
        const destDir = path.join(dir, kabupaten);

        if (!fs.existsSync(zipPath)) {
            console.warn(`SKIP   ${provinsi} - ${kabupaten} (zip tidak ditemukan)`);
            continue;
        }

        if (fs.existsSync(destDir)) {
            console.log(`SKIP   ${provinsi} - ${kabupaten} (sudah diekstrak)`);
            continue;
        }

        try {
            const zip = await unzipper.Open.file(zipPath);
            await zip.extract({ path: destDir });

            // hapus file zip setelah berhasil diekstrak
            fs.unlinkSync(zipPath);

            // hapus README.txt jika ada
            const readmePath = path.join(destDir, 'README.txt');
            if (fs.existsSync(readmePath)) fs.unlinkSync(readmePath);

            // rename file ke nama yang konsisten
            for (const file of fs.readdirSync(destDir)) {
                const lower = file.toLowerCase();
                const oldPath = path.join(destDir, file);

                if (lower.includes('kelurahan')) {
                    fs.renameSync(oldPath, path.join(destDir, 'kelurahan.geojson'));
                } else if (lower.includes('kecamatan')) {
                    fs.renameSync(oldPath, path.join(destDir, 'kecamatan.geojson'));
                } else if (lower.endsWith('.geojson')) {
                    fs.renameSync(oldPath, path.join(destDir, 'kabupaten.geojson'));
                }
            }

            console.log(`OK     ${provinsi} - ${kabupaten}`);
        } catch (e) {
            console.error(`GAGAL  ${provinsi} - ${kabupaten}: ${e.message}`);
        }
    }

    console.log('Ekstraksi selesai.');
}

// ---------------------------------------------------------------------------
// 3. Merge (kecamatan + kelurahan per kabupaten)
// ---------------------------------------------------------------------------

function merge() {
    const links = readLinks();
    ensureDir(DATA_DIR);

    for (const { provinsi, kabupaten } of links) {
        const srcDir = path.join(RAW_DIR, provinsi, kabupaten);
        const kecPath = path.join(srcDir, 'kecamatan.geojson');
        const kelPath = path.join(srcDir, 'kelurahan.geojson');
        const outFile = path.join(DATA_DIR, `${toFileName(provinsi, kabupaten)}.geojson`);

        if (fs.existsSync(outFile)) {
            console.log(`SKIP   ${provinsi} - ${kabupaten}`);
            continue;
        }

        if (!fs.existsSync(kecPath) || !fs.existsSync(kelPath)) {
            console.warn(`SKIP   ${provinsi} - ${kabupaten} (file tidak lengkap)`);
            continue;
        }

        try {
            const kecJson = JSON.parse(fs.readFileSync(kecPath, 'utf-8'));
            const kelJson = JSON.parse(fs.readFileSync(kelPath, 'utf-8'));

            // buat mapping kode kecamatan → nama kecamatan
            const kecNames = {};

            for (const f of kecJson.features) {
                const { kd_kecamatan, nm_kecamatan } = f.properties;
                kecNames[kd_kecamatan] = nm_kecamatan;
            }

            // inject nama provinsi, kabupaten, dan kecamatan ke tiap kelurahan
            for (const f of kelJson.features) {
                const { kd_kecamatan } = f.properties;

                f.properties.nm_dati2 = kabupaten;
                f.properties.nm_propinsi = provinsi;
                f.properties.nm_kecamatan = kecNames[kd_kecamatan] ?? null;
            }

            fs.writeFileSync(outFile, JSON.stringify(kelJson));
            console.log(`OK     ${provinsi} - ${kabupaten}`);
        } catch (e) {
            console.error(`GAGAL  ${provinsi} - ${kabupaten}: ${e.message}`);
        }
    }

    console.log('Merge selesai.');
}

// ---------------------------------------------------------------------------
// 4. Reduce (truncate koordinat + sederhanakan properties)
// ---------------------------------------------------------------------------

function reduce() {
    ensureDir(GEOJSON_DIR);

    const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.geojson'));

    for (const fileName of files) {
        const outPath = path.join(GEOJSON_DIR, fileName);

        if (fs.existsSync(outPath)) {
            console.log(`SKIP   ${fileName}`);
            continue;
        }

        try {
            const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, fileName), 'utf-8'));

            // buang feature dengan geometry null
            data.features = data.features.filter((f) => f.geometry !== null);

            // sederhanakan properties
            data.features = data.features.map((f) => ({
                ...f,
                properties: {
                    prov: f.properties.nm_propinsi,
                    kab: f.properties.nm_dati2,
                    kec: f.properties.nm_kecamatan,
                    kel: f.properties.nm_kelurahan,
                },
            }));

            // truncate koordinat (presisi 6 desimal, buang altitude)
            const truncated = truncate(data, { precision: 6, coordinates: 2 });

            fs.writeFileSync(outPath, JSON.stringify(truncated));
            console.log(`OK     ${fileName}`);
        } catch (e) {
            console.error(`GAGAL  ${fileName}: ${e.message}`);
        }
    }

    console.log('Reduce selesai.');
}

// ---------------------------------------------------------------------------
// 5. Index (buat index.json berisi bbox tiap file)
// ---------------------------------------------------------------------------

function index() {
    const files = fs.readdirSync(GEOJSON_DIR).filter((f) => f.endsWith('.geojson'));
    const indexData = [];

    for (const fileName of files) {
        try {
            const data = JSON.parse(fs.readFileSync(path.join(GEOJSON_DIR, fileName), 'utf-8'));
            const boundary = bbox(data);
            const { prov, kab } = data.features[0]?.properties ?? {};

            indexData.push({
                name: fileName.replace('.geojson', ''),
                prov,
                kab,
                bbox: boundary,
            });

            console.log(`OK     ${fileName}`);
        } catch (e) {
            console.error(`GAGAL  ${fileName}: ${e.message}`);
        }
    }

    fs.writeFileSync(path.join(GEOJSON_DIR, 'index.json'), JSON.stringify(indexData, null, 2));
    console.log(`Index selesai. ${indexData.length} file diindeks.`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const STAGES = { download, extract, merge, reduce, index };
const stage = process.argv[2];

if (!stage || !STAGES[stage]) {
    console.log(`
penggunaan: node scripts/process.js <tahap>
 
tahap yang tersedia (jalankan berurutan):
  download  - download file .zip per kabupaten
  extract   - ekstrak dan bersihkan file .zip
  merge     - gabungkan data kecamatan + kelurahan
  reduce    - truncate koordinat & sederhanakan properties
  index     - buat file index.json
    `);
    process.exit(0);
}

STAGES[stage]();
