/* =========================================================
   KONFIGURASI: cukup ubah bagian ini.
   ========================================================= */
// Teks bisa berupa string biasa atau per bahasa: { id, en, ms, zh, th, ja, ko }
const ACCOUNT_HOLDER = "TAFAZZUL HAQQI LUBIS";

const PAYMENT_CONFIG = {
  businessName: "Fotokopi Haqqineering",
  tagline: {
    id: "Halaman Pembayaran Resmi",
    en: "Official Payment Page",
    ms: "Halaman Pembayaran Rasmi",
    zh: "官方付款页面",
    th: "หน้าชำระเงินอย่างเป็นทางการ",
    ja: "公式お支払いページ",
    ko: "공식 결제 페이지"
  },
  monogram: "FH",
  defaultTab: 'bank',   // 'bank' | 'ewallet' | 'qris' | null
  whatsappNumber: "",   // contoh format: "628xxxxxxxxxx"; kosong = tombol disembunyikan

  // accountNumber = angka mentah (yang disalin); accountNumberDisplay = tampilan
  // enabled: false = disembunyikan dari pelanggan; maintenance: true = tampil label maintenance & tombol salin dikunci
  banks: [
    { id: "mandiri", enabled: true, maintenance: false, maintenanceNote: "", label: "Mandiri", name: "Bank Mandiri", shortCode: "MDR", logo: "assets/logo-mandiri.png", accentColor: "#003d79", accountNumber: "1050023687381", accountNumberDisplay: "10500 2368 7381", accountHolder: ACCOUNT_HOLDER, note: "" },
    {
      id: "bri",
      enabled: true,
      maintenance: false,
      maintenanceNote: "",
      label: "BRI",
      name: "Bank Rakyat Indonesia (BRI)",
      shortCode: "BRI",
      logo: "assets/logo-bri.webp",
      accentColor: "#00529c",
      accountNumber: "026601089626500",
      accountNumberDisplay: "0266 01 089626 50 0",
      accountHolder: ACCOUNT_HOLDER,
      note: {
        id: "Jika transfer di bawah Rp10.000, silakan gunakan aplikasi Qita by BRI.",
        en: "If transferring below Rp10,000, please use the Qita by BRI app.",
        ms: "Jika membuat pindahan di bawah Rp10,000, sila gunakan aplikasi Qita by BRI.",
        zh: "如果转账金额低于 Rp10,000，请使用 Qita by BRI 应用。",
        th: "หากโอนเงินต่ำกว่า Rp10,000 กรุณาใช้แอป Qita by BRI",
        ja: "Rp10,000 未満のお振込は Qita by BRI アプリをご利用ください。",
        ko: "Rp10,000 미만 이체 시 Qita by BRI 앱을 이용해 주세요."
      },
      noteLink: {
        url: "https://play.google.com/store/apps/details?id=id.co.bri.brimons",
        label: {
          id: "Download Qita by BRI",
          en: "Download Qita by BRI",
          ms: "Muat turun Qita by BRI",
          zh: "下载 Qita by BRI",
          th: "ดาวน์โหลด Qita by BRI",
          ja: "Qita by BRI をダウンロード",
          ko: "Qita by BRI 다운로드"
        }
      }
    },
    { id: "jago", enabled: true, maintenance: false, maintenanceNote: "", label: "Bank Jago", name: "Bank Jago / Jago Syariah", shortCode: "JGO", logo: "assets/logo-jago.png", accentColor: "#f59e0b", accountNumber: "501121960058", accountNumberDisplay: "5011 2196 0058", accountHolder: ACCOUNT_HOLDER, note: "" },
    { id: "blu", enabled: true, maintenance: false, maintenanceNote: "", label: "Blu By / BCA Digital", name: "Blu By / BCA Digital", shortCode: "BLU", logo: "assets/logo-bca-digital.png", accentColor: "#0060af", accountNumber: "002464483659", accountNumberDisplay: "0024 6448 3659", accountHolder: ACCOUNT_HOLDER, note: "" }
  ],
  // E-Wallet disatukan dalam 1 nomor tujuan
  ewallets: [
    {
      id: "ewallet-all",
      enabled: true,
      maintenance: false,
      maintenanceNote: "",
      name: "GoPay, DANA, ShopeePay",
      shortCode: "EW",
      logos: [
        { src: "assets/logo-gopay.png", alt: "GoPay" },
        { src: "assets/logo-dana.png", alt: "DANA" },
        { src: "assets/logo-shopeepay.png", alt: "ShopeePay" }
      ],
      accentColor: "#0a66b3",
      phoneNumber: "085262945046",
      phoneNumberDisplay: "0852 6294 5046",
      accountHolder: ACCOUNT_HOLDER,
      note: {
        id: "Satu nomor untuk semua E-Wallet (GoPay, DANA, ShopeePay).",
        en: "One number for all E-Wallets (GoPay, DANA, ShopeePay).",
        ms: "Satu nombor untuk semua E-Dompet (GoPay, DANA, ShopeePay).",
        zh: "一个号码适用于所有电子钱包（GoPay、DANA、ShopeePay）。",
        th: "หมายเลขเดียวสำหรับทุกอีวอลเล็ต (GoPay, DANA, ShopeePay)",
        ja: "すべての電子マネー（GoPay・DANA・ShopeePay）共通の番号です。",
        ko: "모든 전자지갑(GoPay, DANA, ShopeePay) 공통 번호입니다."
      }
    }
  ],
  qris: {
    merchantName: "FOTOKOPI HAQQINEERING",
    logo: "assets/logo-qris.png",
    items: [
      {
        id: "qris-gopay",
        enabled: true,
        maintenance: false,
        maintenanceNote: "",
        name: "QRIS GoPay",
        shortCode: "GP",
        logo: "assets/logo-gopay.png",
        accentColor: "#00aed6",
        merchantName: "FOTOKOPI HAQQINEERING",
        nmid: "ID1025452539048",
        imageSrc: "assets/qris-gopay.png",
        note: {
          id: "Scan menggunakan aplikasi mobile banking atau e-wallet yang mendukung QRIS.",
          en: "Scan with a mobile banking or e-wallet app that supports QRIS.",
          ms: "Imbas dengan aplikasi perbankan mudah alih atau e-dompet yang menyokong QRIS.",
          zh: "请使用支持 QRIS 的手机银行或电子钱包应用扫码。",
          th: "สแกนด้วยแอปธนาคารบนมือถือหรืออีวอลเล็ตที่รองรับ QRIS",
          ja: "QRIS 対応のモバイルバンキングまたは電子マネーアプリでスキャンしてください。",
          ko: "QRIS를 지원하는 모바일 뱅킹 또는 전자지갑 앱으로 스캔하세요."
        }
      },
      {
        id: "qris-mandiri",
        enabled: true,
        maintenance: false,
        maintenanceNote: "",
        name: "QRIS Mandiri",
        shortCode: "MDR",
        logo: "assets/logo-mandiri.png",
        accentColor: "#003d79",
        merchantName: "FOTOKOPI HAQQINEERING",
        nmid: "",
        imageSrc: "assets/qris-mandiri.jpg",
        note: {
          id: "Scan menggunakan aplikasi mobile banking atau e-wallet yang mendukung QRIS.",
          en: "Scan with a mobile banking or e-wallet app that supports QRIS.",
          ms: "Imbas dengan aplikasi perbankan mudah alih atau e-dompet yang menyokong QRIS.",
          zh: "请使用支持 QRIS 的手机银行或电子钱包应用扫码。",
          th: "สแกนด้วยแอปธนาคารบนมือถือหรืออีวอลเล็ตที่รองรับ QRIS",
          ja: "QRIS 対応のモバイルバンキングまたは電子マネーアプリでスキャンしてください。",
          ko: "QRIS를 지원하는 모바일 뱅킹 또는 전자지갑 앱으로 스캔하세요."
        }
      }
    ],
    nmid: "",
    imageSrc: "",
    note: {
      id: "Scan menggunakan aplikasi mobile banking atau e-wallet yang mendukung QRIS.",
      en: "Scan with a mobile banking or e-wallet app that supports QRIS.",
      ms: "Imbas dengan aplikasi perbankan mudah alih atau e-dompet yang menyokong QRIS.",
      zh: "请使用支持 QRIS 的手机银行或电子钱包应用扫码。",
      th: "สแกนด้วยแอปธนาคารบนมือถือหรืออีวอลเล็ตที่รองรับ QRIS",
      ja: "QRIS 対応のモバイルバンキングまたは電子マネーアプリでスキャンしてください。",
      ko: "QRIS를 지원하는 모바일 뱅킹 또는 전자지갑 앱으로 스캔하세요."
    }
  }
};

