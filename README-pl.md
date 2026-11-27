# SlopShield

[English](README.md) | **Polski**

Rozszerzenie Chrome (Manifest V3) dbające o prywatność: zwija lub ukrywa AI slop na YouTube, Google, X/Twitter, Reddicie i Facebooku. To lista blokad plus jawne wzorce slopu, a nie ogólna detekcja AI: działa na listach prowadzonych przez społeczność, Twoich własnych oznaczeniach i kilku oczywistych szablonach tekstowych. Wszystko dzieje się lokalnie: bez telemetrii, bez analityki, bez konta, bez zdalnego kodu.

<img src="docs/images/popup-en.png" alt="Popup SlopShield: główny przełącznik, moduły, próg czułości, tryb akcji i liczniki blokad per moduł" width="320">

*Popup (interfejs angielski): główny przełącznik, moduły, czułość, tryb akcji i liczniki blokad.*

## Funkcje

- **YouTube:** dopasowuje karty w feedzie, wyszukiwaniu i na kanale do listy `Override92/AiSList`, a Shorts dostają nakładkę z przyciskiem „Następny”. Flaga w pasku sterowania odtwarzacza oznacza bieżący film albo kanał jako AI; oznaczone elementy znikają ze strony.
- **Google:** zwija blok AI Overview.
- **X/Twitter:** lista odpowiedzi AI KillSlop oraz ważone heurystyki tekstu PL/EN z lokalną whitelistą („To nie AI”) i ręcznymi blokadami („Oznacz jako slop”), które ukrywają kolejne posty tego konta.
- **Reddit, Facebook:** te same heurystyki tekstu PL/EN, whitelista i ręczne blokady.
- **Obrazy:** analiza metadanych binarnych (chunki tekstowe PNG, EXIF/XMP w JPEG, WebP, IPTC/XMP `DigitalSourceType`, C2PA/JUMBF) dla obrazów, które trafiają do warstwy 1.
- **Sterowanie:** główny przełącznik, przełączniki modułów, próg czułości (0,50–0,95), tryb zwijania z paskiem albo twardego ukrywania, liczniki blokad per moduł w popupie oraz liczniki przeskanowane / zablokowane i eksport/import danych lokalnych w ustawieniach.
- **Interfejs:** polski i angielski, zgodnie z językiem przeglądarki.

## Co nowego w 0.2.0

- **Flaga w odtwarzaczu YouTube.** Przycisk w pasku sterowania oznacza bieżący film albo cały kanał jako AI. Oznaczone filmy i kanały znikają z feedu, wyszukiwania i rekomendacji; na oznaczonej stronie filmu odtwarzacz jest ukryty, a zamiast niego jest przycisk „Pokaż mimo to”, żeby karta nie była ślepą uliczką.
- **Edytowalna lista ręcznych blokad.** Ustawienia → Ręczne blokady pokazują wszystkie klucze i pozwalają dodawać nowe: `youtube:@handle`, `youtube:video:<id>`, `x:@handle`, `reddit:u/autor`, `facebook:<hash>`, `hash:<sha1>`. Lista przewija się we własnym boksie.
- **Liczniki przeskanowanych.** Statystyki pokazują `przeskanowane / zablokowane` per moduł. Zero przeskanowanych na stronie pełnej kart oznacza, że selektory przestały pasować — to wczesny sygnał zepsutego adaptera.
- **Eksport/import danych lokalnych.** Whitelistę i ręczne blokady można wyeksportować do JSON i scalić z powrotem, więc odinstalowanie albo zmiana przeglądarki ich nie gubi.
- **Ikona rozszerzenia.** Bursztynowa tarcza z ciemnym pasem, na pasku Chrome i w liście rozszerzeń.
- **Mniej błędów w konsoli.** Content scripty milczą po przeładowaniu rozszerzenia, zamiast rzucać `Extension context invalidated`.

## Ograniczenia

- Detekcja to dopasowywanie wzorców, nie ogólny detektor AI. Będą pominięcia.
- YouTube pokrywa handle z AiSList plus Twoje oznaczenia; kanały spoza tych list nie są oceniane.
- Eksport KillSlop dla X publikuje obecnie 29 kont, z czego 10 z `@handle`; wiersze z samym numerycznym id są pomijane, bo DOM X daje handle, nie id. Dlatego lista X łapie dziś bardzo mało.
- Większość CDN-ów usuwa metadane: z 124 obrazów na żywo z X, Reddita i Google żaden nie miał znaczników C2PA/XMP/IPTC, więc metadane obrazów rzadko coś łapią.
- Facebook jest eksperymentalny: opiera się na geometrii i hashu tekstu, bo jego posty renderują się jako elementy o zerowym rozmiarze.
- Oznaczony kanał YouTube ukrywa karty w feedzie, wyszukiwaniu i na zakładkach kanału. Rekomendacje w panelu bocznym strony filmu nie mają linku kanału, więc oznaczenie kanału ich nie usuwa — trzeba oznaczać pojedyncze filmy.
- Usunięcie wpisu z whitelisty działa na przyszłe skany; już zwinięte elementy zostają do przeładowania strony. To samo dotyczy ręcznych blokad.

## Instalacja

### Z wydania (zalecane)

1. Otwórz stronę [Releases](https://github.com/AnonBOTpl/SlopShield/releases) i pobierz `slopshield-0.2.0.zip`.
2. Rozpakuj w stałym miejscu; folder musi mieć `manifest.json` w katalogu głównym.
3. Otwórz `chrome://extensions`, włącz **Tryb dewelopera**, wybierz **Załaduj rozpakowane** i wskaż rozpakowany folder.
4. Odśwież otwarte karty YouTube/X/Reddita, żeby content scripty się podłączyły.

### Ze źródeł (unpacked)

1. `npm install`
2. `npm run build`
3. Otwórz `chrome://extensions`, włącz **Tryb dewelopera**, wybierz **Załaduj rozpakowane** i wskaż `dist/`.

## Wydania

Każde wydanie ma jeden plik, `slopshield-<wersja>.zip`, zbudowany z `dist/`: samo rozszerzenie — manifest, service worker, content scripty, popup, ustawienia, dokument offscreen, tłumaczenia i ikony. W środku nie ma źródeł, testów, dokumentacji, `node_modules` ani narzędzi deweloperskich. Instaluje się je przez **Załaduj rozpakowane**; Chrome Web Store nie jest używany.

## Prywatność

- Zero telemetrii, żadne dane przeglądania nie opuszczają urządzenia.
- Zapytania wychodzące są ograniczone do:
  - `https://raw.githubusercontent.com/Override92/AiSList/*` — synchronizacja listy blokad (alarm co 24 h).
  - `https://api.killslop.app/api/v1/export/x-accounts.json` — synchronizacja listy odpowiedzi AI na X (alarm co 6 h).
  - Bajty obrazów z obsługiwanych CDN-ów, pobierane z `credentials: 'omit'` i analizowane lokalnie.
- Dane trzymane są w `chrome.storage.local`: ustawienia, cache list, whitelista, ręczne blokady i liczniki. Ustawienia → **Dane lokalne** eksportują je do JSON i scalają z powrotem przy imporcie; bez eksportu przepadają przy odinstalowaniu.
- Uprawnienia: `storage`, `alarms`, `offscreen` oraz konkretne hosty obrazów i list. Bez `<all_urls>`, bez zdalnych skryptów, bez `wasm-unsafe-eval`.

## Rozwój

- `npx tsc --noEmit` — typecheck.
- `npm test` — Vitest; zamknięty zestaw holdout jest wyłączony i działa tylko przez `npm run test:holdout`.
- `npm run build` — wieloprzebiegowy build Vite do `dist/`.

Warstwa 2 (modele ONNX tekst/obraz) została usunięta po benchmarku jakości: żaden testowany model nie łączył sensownego pokrycia z niskim odsetkiem fałszywych trafień. Szczegóły w `docs/FINDINGS.md` i `docs/DEVLOG.md`.

## Licencje i atrybucja

- **Kod:** [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). Użycie, zmiany i udostępnianie do celów niekomercyjnych; przy każdej kopii zachowaj tekst licencji i linię `Required Notice:`. Użycie komercyjne wymaga osobnej zgody właściciela.
- **Dane listy blokad:** [Override92/AiSList](https://github.com/Override92/AiSList), **CC BY-NC 4.0**. Pobierane w czasie działania, nigdy nie dołączane do paczki.
- **Dane listy X:** [KillSlop](https://killslop.app), **CC BY-SA 4.0**, atrybucja `KillSlop (https://killslop.app)`. Pobierane w czasie działania, nigdy nie dołączane; wszystko, co z nich powstanie, musi zostać na tej samej licencji.
- Te licencje dotyczą danych, nie kodu: paczka dołączająca dane dodawałaby ich warunki.
