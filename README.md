# translater

Tarayıcıda çalışan, tamamen yerel iki dilli canlı çeviri ve sesli tercüme arayüzü. Mikrofona basıp kendi dilinde konuşursun; karşı taraf kendi dilinde duyar, döküm ve çeviri aynı ekranda görünür.

Cicada’nın fikrinden esinlenen, Türkçe öncelikli ve tek dosyalık bir web uygulaması. Sunucu yok, hesap yok, analitik yok: `index.html`, CSS ve birkaç JavaScript modülü. Cicada ile resmi bir bağlantısı yoktur.

![Translater arayüzü](docs/ekran.png)

<sub>Mobil düzen: [ekran-mobil.png](docs/ekran-mobil.png)</sub>

## Ne yapıyor

- **İki yönlü konuşma** — “Sen konuş” ve “Karşı taraf” düğmeleriyle sırayla konuşursun; her cümle karşı tarafın diline çevrilir.
- **Canlı döküm** — özgün cümle küçük, çevirisi büyük olarak akar. Cümle bazında gecikme gösterilir.
- **Sesli okuma** — çeviri, hedef dilin sistem sesiyle okunur. Aynı cihazda yüz yüze görüşmede karşı taraf duyar.
- **Yazarak çeviri** — mikrofon yoksa veya sessiz ortamdaysan metni yazıp çevirebilirsin.
- **Görüşme özeti** — tek tuşla Türkçe özet, ana noktalar ve yapılacaklar çıkarılır.
- **Dışa aktarma** — döküm ve özet Markdown olarak indirilir (frontmatter dahil).
- **Yerel kayıt** — görüşme tarayıcıda saklanır; sekmeyi kapatıp döndüğünde devam eder.
- **33 dil** — Türkçe, İngilizce, Almanca, Arapça, Rusça, Çince, Japonca ve daha fazlası; arayüzden seçilir.

## Hızlı başlangıç

Gereken tek şey Node.js 18 veya üzeri.

```bash
npm start
```

Ardından **http://127.0.0.1:4173** adresini aç. Windows’ta `start.bat` dosyasına çift tıklaman da yeterli; macOS/Linux’ta `./start.sh`.

Mikrofon için tarayıcı izni gerekir. Chrome veya Edge kullan; Safari’de konuşma tanıma desteği sınırlıdır.

## API ayarı

Sağ üstteki **Ayarlar** düğmesini aç:

| Alan | Örnek |
| --- | --- |
| Base URL | `https://api.openai.com` veya `https://openrouter.ai/api/v1` |
| API anahtarı | `sk-…` (yerel sunucuda boş bırakılabilir) |
| Model | `gpt-4o-mini`, `gpt-4.1-mini`, `llama-3.3-70b-versatile` … |

Uygulama **yalnızca** `${baseUrl}/v1/chat/completions` ucunu kullanır. Başka bir uç nokta çağrılmaz; `/v1` eklemene gerek yok, adres otomatik tamamlanır. `Bağlantıyı test et` düğmesi küçük bir istek atıp gecikmeyi gösterir.

![Ayarlar: base URL, API anahtarı ve model](docs/ayarlar.png)

Yerel modeller için:

```text
Ollama       http://127.0.0.1:11434     model: qwen3:8b
LM Studio    http://127.0.0.1:1234      model: yerel model adı
vLLM         http://127.0.0.1:8000
```

Yerel adreslerde anahtar boş bırakılabilir. Tarayıcıdan doğrudan istek atıldığı için sağlayıcının **CORS** izni vermesi gerekir; çoğu sağlayıcı ve yerel sunucu verir. CORS hatası alırsan uç noktayı tarayıcıdan çağrıya izin veren bir sağlayıcıya taşı.

## Kullanım

1. Üstteki dil düğmelerinden kendi dilini ve karşı tarafın dilini seç.
2. **Sen konuş** düğmesine bas, cümleni söyle. Tarayıcı cümleyi bitirince çeviri akar ve sesli okunur.
3. Karşı taraf konuşunca **Karşı taraf** düğmesine bas. Çeviri senin dilinde okunur.
4. Bitirmek için aynı düğmeye tekrar bas. `Esc` de dinlemeyi durdurur.
5. Sağdaki panelden özet çıkar, Markdown indir veya yeni görüşme başlat.

İpuçları:

- Kulaklık takılıysa sesli okumayı karşı taraf duymaz; yüz yüze görüşmede hoparlör kullan.
- Aynı anda iki kişi konuşursa tanıma kaçırabilir; sırayla konuşmak en iyi sonucu verir.
- Cümle bitince kısa bir duraklama, çevirinin daha doğru olmasını sağlar.
- Uzun konuşmalarda sağdaki oturum süresi ve cümle sayısı canlı güncellenir.

### Online görüşme / sistem sesi

Tarayıcı, toplantı uygulamasının iç sesini doğrudan yakalayamaz. Bunun yerine bir loopback aygıtı kullan:

- **macOS:** BlackHole 2ch kur, sistem çıkışını ve girişini buna yönlendir.
- **Windows:** VB-Cable kur, “CABLE Output” aygıtını varsayılan giriş yap.
- **Linux:** PulseAudio/PipeWire “Monitor of …” kaynağını varsayılan giriş yap.

Sonra **Karşı taraf** dilini seçip dinlemeyi başlat; çeviri altyazı olarak akar. Çevrilmiş sesi toplantıya enjekte etmek için sanal mikrofon yönlendirmesi gerekir; bu sürüm yalnızca sesi hoparlörden okur.

## Gizlilik

- Sunucu, hesap, telemetri ve CDN yok. `server.mjs` yalnızca yerel dosyaları sunar.
- API anahtarı `localStorage`’da tutulur; “Anahtarı bu cihazda sakla” işaretini kaldırırsan yalnızca o oturumda kalır. Anahtar yalnızca girdiğin uç noktaya gönderilir.
- Döküm ve özet bu tarayıcıda saklanır; “Görüşmeyi bu cihazda sakla” kapatılabilir.
- Konuşma tanıma tarayıcının kendi servisidir. Chrome sesi Google’a, Edge Microsoft’a gönderebilir; bu, uygulamanın API ayarından bağımsızdır. Tamamen yerel tanıma için tarayıcı desteği beklenmeli veya yerel bir Whisper akışı eklenmeli.

## Sınırlamalar

- Konuşma tanıma Web Speech API’ye bağlı; Chrome/Edge dışında güvenilir değil.
- Hoparlörden çıkan ses mikrofona geri dönebilir. Uygulama sesli okuma sırasında dinlemeyi geçici olarak durdurur, yine de kulaklık en temizi.
- Konuşmacı ayrımı (diarization) ve ses kaydı bu sürümde yok.
- Toplantıya sanal mikrofonla ses basma yok.
- Çeviri kalitesi seçilen modele bağlı; `temperature` düşük tutuldu.
- Uzun dökümlerde özet için son 24.000 karakter gönderilir.

## Geliştirme

```text
index.html          arayüz iskeleti
css/app.css         tasarım ve responsive düzen
js/app.js           durum, olaylar, döküm ve panel
js/ai.js            OpenAI uyumlu /v1/chat/completions istemcisi
js/speech.js        Web Speech API tanıma + speechSynthesis
js/core.js          adres normalizasyonu, SSE, Markdown, dışa aktarma
js/store.js         localStorage ayar ve oturum
js/languages.js     dil listesi
tools/mock-server.mjs  anahtarsız denemek için sahte uç nokta
tests/core.test.mjs saf fonksiyon testleri
```

```bash
npm test          # birim testleri
npm run mock      # http://127.0.0.1:8787 üzerinde sahte API
npm start         # uygulama
```

Mock uç noktayı denemek için Ayarlar’da Base URL’yi `http://127.0.0.1:8787`, modeli `mock` yap; anahtarı boş bırakabilirsin. Örnek görüşme düğmesi API olmadan arayüzü gösterir.

Tasarım: sıcak kâğıt zemin (`#F6F3EC`), mürekkep (`#1B1916`), tek vurgu (`#C43F27`); 4 px ızgara, iki yazı tipi (sistem serif + sans) ve tek çizgi ikon seti. Harici font, ikon paketi veya CSS çerçevesi yok.

## Lisans

MIT. Ayrıntılar için [LICENSE](LICENSE).
