import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point } from '@turf/helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = 5000;
const GEOJSON_DIR = path.join(__dirname, 'geojson');

const BOUNDS = {
    lng: { min: 95.0, max: 141.0 },
    lat: { min: -11.0, max: 6.0 },
};

// ---------------------------------------------------------------------------

const app = express();

app.use(helmet());
app.use(cors());

// ---------------------------------------------------------------------------

let indexData;

try {
    indexData = JSON.parse(fs.readFileSync(path.join(GEOJSON_DIR, 'index.json'), 'utf-8'));
} catch {
    console.error('Gagal memuat index.json. Pastikan direktori geojson/ ada dan telah dikonfigurasi dengan benar.');
    process.exit(1);
}

// ---------------------------------------------------------------------------

function isValidCoordinate(lat, lng) {
    lat = parseFloat(lat);
    lng = parseFloat(lng);

    if (isNaN(lat) || isNaN(lng)) return false;

    const inLatRange = lat >= BOUNDS.lat.min && lat <= BOUNDS.lat.max;
    const inLngRange = lng >= BOUNDS.lng.min && lng <= BOUNDS.lng.max;

    return inLatRange && inLngRange;
}

function findRegion(lat, lng) {
    lat = parseFloat(lat);
    lng = parseFloat(lng);

    const candidates = indexData.filter((item) => {
        const [minLng, minLat, maxLng, maxLat] = item.bbox;
        return lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
    });

    if (candidates.length === 0) return null;

    const pt = point([lng, lat]);

    for (const candidate of candidates) {
        const filePath = path.join(GEOJSON_DIR, `${candidate.name}.geojson`);
        const geojson = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        const match = geojson.features.find((f) => booleanPointInPolygon(pt, f));
        if (match) return match.properties;
    }

    return null;
}

// ---------------------------------------------------------------------------

app.get('/reverse-geocode', (req, res) => {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
        return res.status(400).json({
            message: 'Parameter lat dan lng wajib diisi.',
        });
    }

    if (!isValidCoordinate(lat, lng)) {
        return res.status(400).json({
            message: 'Nilai lat atau lng tidak valid. Pastikan berupa angka dan berada dalam wilayah Indonesia.',
        });
    }

    try {
        const region = findRegion(lat, lng);

        if (!region) {
            return res.status(404).json({
                message: 'Koordinat tidak ditemukan.',
            });
        }

        res.json(region);
    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: 'Terjadi kesalahan pada server.',
        });
    }
});

// ---------------------------------------------------------------------------

app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
});
