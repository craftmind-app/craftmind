<div align="center">

  <img src="assets/icon.svg" width="84" alt="CraftMind Logo" /> -->

  <h1>CraftMind</h1>
  <p><strong>Sıra Beklemeye Son! 10 Saniyede Yapay Zeka Destekli Minecraft Sunucun Hazır.</strong></p>
  <p><em>No queues. No port forwarding. AI-powered Minecraft server management in 10 seconds.</em></p>

  <p>
    <a href="https://craftmind-app.xyz"><strong>🌐 Resmi Web Sitesi (craftmind-app.xyz)</strong></a> •
    <a href="https://craftmind-app.xyz"><strong>⬇️ İndir (Windows & Linux)</strong></a> •
    <a href="#lisans--license"><strong>⚖️ Lisans</strong></a>
  </p>

  ![Version](https://shields.io)
  ![Platform](https://shields.io)
  ![Tech](https://shields.io)
  ![License](https://shields.io)

</div>

---

## 🚀 CraftMind Nedir?

**CraftMind**, ağır web panelleri, uzun sıra beklemeleri ve karmaşık modem/port yönlendirme ayarlarıyla uğraşmadan saniyeler içinde kendi Minecraft sunucunu kurmanı ve yapay zeka ile yönetmeni sağlayan hafif bir masaüstü uygulamasıdır.

* ⚡ **10 Saniyede Otomatik Kurulum:** PaperMC, Purpur ve Vanilla çekirdeklerini doğru Java sürümüyle otomatik indirir ve yapılandırır.
* 🌐 **Port Açmak Yok (Girişsiz TCP Tüneli):** Modem arayüzüne girmeden veya Hamachi kullanmadan arkadaşlarının bağlanabileceği IP adresini tek tıkla oluşturur.
* 🤖 **AI Admin & Konsol Asistanı:** Doğal dille oyun içi komutlar çalıştır (`"herkese elmas kılıç ver"` -> `/give @a diamond_sword`), eklenti kur veya konsol çökme loglarını anında analiz edip çöz.
* 🧠 **Akıllı RAM Yönetimi:** Tauri ve Rust mimarisi sayesinde arka planda neredeyse hiç kaynak tüketmez; sistem belleğinin tamamını sunucuna bırakır.

---

## 📦 Kurulum ve İndirme

En güncel kararlı sürümü işletim sistemine göre **[Releases](https://github.com)** sayfasından veya **[craftmind-app.xyz](https://craftmind-app.xyz)** üzerinden indirebilirsin:

| İşletim Sistemi | Dosya Formatı | Kurulum Notu |
| :--- | :--- | :--- |
| **Windows (10/11)** | `.exe` | İndirip doğrudan çalıştırın. |
| **Linux (x86_64)** | `.AppImage` | `chmod +x CraftMind*.AppImage` komutuyla çalıştırma izni verip başlatın. |

---

## 🛠️ Geliştirme Ortamında Çalıştırma (Build from Source)

Projeyi kendi bilgisayarında derlemek için **Node.js (v18+)** ve **Rust / Cargo** kurulu olmalıdır:

```bash
# 1. Depoyu klonla
git clone https://github.com/craftmind-app/craftmind/
cd craftmind

# 2. Bağımlılıkları yükle
npm install

# 3. Geliştirme modunda başlat
npm start

# 4. Üretim (Production) paketi oluştur
npm run build
```

---

## 🤝 Katkıda Bulunma ve Geri Bildirim

Hata bildirimleri (Bug Report), özellik önerileri veya sponsorluk/iş birliği talepleri için GitHub Issues bölümünü kullanabilir veya **[craftmind-app.xyz](https://craftmind-app.xyz)** üzerindeki iletişim formunu doldurabilirsin.

---

## ⚖️ Lisans / License

Bu proje **PolyForm Noncommercial License 1.0.0** kapsamında lisanslanmıştır.

* ✅ **İzin Verilen Kullanım:** Kişisel, eğitimsel ve ticari olmayan (non-commercial) tüm projelerde kaynak kodu inceleyebilir, derleyebilir ve değiştirebilirsiniz.
* ❌ **Ticari Kullanım Yasağı:** Bu yazılım veya kaynak kodu doğrudan ya da dolaylı olarak ticari gelir elde etmek, ücretli bir hizmetin parçası olarak satmak veya ticari avantaj sağlamak amacıyla **kullanılamaz**.
* 🏷️ **Atıf (İsim Belirtme) Zorunluluğu:** Kaynak kodu veya türevlerini paylaşırken orijinal geliştirici bilgisini (**CraftMind / craftmind-app**) ve lisans metnini görünür şekilde korumanız zorunludur.

Detaylı lisans metni için deponun ana dizinindeki [`LICENSE`](LICENSE) dosyasına bakabilirsiniz.

> Copyright (c) 2026 **CraftMind** (`craftmind-app`). All non-commercial rights governed by PolyForm Noncommercial License 1.0.0.
