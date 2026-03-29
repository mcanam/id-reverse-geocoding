# id-reverse-geocoding

REST API sederhana untuk reverse geocoding wilayah administratif Indonesia. Mengembalikan data wilayah (Provinsi, Kabupaten/Kota, Kecamatan, Desa/Kelurahan) berdasarkan koordinat latitude dan longitude.

## Teknologi

- **Runtime:** Node.js
- **Framework:** Express
- **Geospatial:** `@turf/boolean-point-in-polygon`, `@turf/truncate`

## Cara Kerja

Pencarian dilakukan dalam dua tahap untuk menjaga performa tetap cepat (< 3ms):

1. **Bbox filtering**: koordinat dicocokkan dengan bounding box di `index.json` untuk mendapatkan kandidat file GeoJSON yang relevan.
2. **Point-in-polygon**: hanya file kandidat yang dimuat dan dicek menggunakan `@turf/boolean-point-in-polygon`.

## Instalasi

### 1. Clone repositori

```bash
git clone https://github.com/mcanam/id-reverse-geocoding.git
cd id-reverse-geocoding
npm install
```

### 2. Siapkan data GeoJSON

Ekstrak file `geojson.tar.xz` yang tersedia di halaman [Releases](../../releases), lalu pastikan hasil ekstraksi berada di folder `geojson/` tanpa subdirektori.

```bash
tar -xf geojson.tar.xz
```

Struktur folder yang diharapkan:

```
geojson/
├── index.json
├── aceh.geojson
├── bali.geojson
└── ...
```

### 3. Jalankan server

```bash
node index.js
```

Server berjalan di `http://localhost:5000`.

## API

### `GET /reverse-geocode`

**Query Parameters**

| Parameter | Tipe   | Keterangan          |
| --------- | ------ | ------------------- |
| `lat`     | number | Latitude koordinat  |
| `lng`     | number | Longitude koordinat |

**Contoh request**

```
GET /reverse-geocode?lat=-6.2088&lng=106.8456
```

**Contoh response**

```json
{
    "prov": "DKI JAKARTA",
    "kab": "Kota Administrasi Jakarta Selatan",
    "kec": "Setiabudi",
    "kel": "Pasar Manggis"
}
```

**Error**

| Status | Keterangan                                                              |
| ------ | ----------------------------------------------------------------------- |
| `400`  | Parameter `lat` atau `lng` tidak ada                                    |
| `400`  | Nilai `lat` atau `lng` bukan angka atau di luar batas wilayah Indonesia |
| `404`  | Koordinat tidak ditemukan                                               |
| `500`  | Internal server error                                                   |

## Sumber Data

Data GeoJSON batas administrasi bersumber dari [Geoservice BIG](https://geoservice.big.go.id) yang dikelola oleh **Badan Informasi Geospasial (BIG)**, dan didistribusikan ulang melalui [rkurniawan.blog](https://rkurniawan.blog/2025/05/01/unduh-file-geojson-batas-administrasi-pemekaran-38-provinsi-indonesia). Mencakup 38 provinsi dengan data pemekaran wilayah terbaru. Data kemudian diproses menggunakan `@turf/truncate` untuk mengurangi ukuran file (menjadi ~1GB -> ~140MB setelah kompresi).

## Disclaimer

Data batas wilayah yang digunakan mungkin tidak sepenuhnya akurat atau mencerminkan kondisi administratif terkini. Gunakan dengan pertimbangan yang sesuai.
