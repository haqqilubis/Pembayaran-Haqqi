// Data graf. Syarat e <= 3v - 6 berlaku untuk graf sederhana terhubung dengan v >= 3.
const v = 6;
const e = 15;

const batas = 3 * v - 6;
const terpenuhi = e <= batas;

const angka = (n) => `<span class="number">${n}</span>`;
const isi = (id, html) => { document.getElementById(id).innerHTML = html; };

isi("nilai-v", v);
isi("nilai-e", e);
isi("langkah-1", `${e} &le; 3(${angka(v)}) - ${angka(6)}`);
isi("langkah-2", `${e} &le; ${angka(3 * v)} - ${angka(6)}`);
isi("hasil", `<span class="variable">${e}</span> &le; ${angka(batas)} ?`);

isi("teks-validasi", `Pernyataan Bernilai ${terpenuhi ? "BENAR" : "SALAH"}`);
isi("badge-status", terpenuhi ? "TRUE" : "FALSE");
document.getElementById("kotak-validasi").classList.toggle("valid", terpenuhi);
isi("penjelasan", terpenuhi
    ? `Jumlah sisi (${e}) tidak melebihi batas (${batas}), maka syarat perlu <strong>terpenuhi</strong>.`
    : `Karena jumlah sisi (${e}) melebihi batas maksimum sisi planar (${batas}), maka syarat planaritas <strong>tidak terpenuhi</strong>.`);
