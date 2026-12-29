# Kurczak z Przyszyta Głową

Kurczak z krzywo przyszyta głową biega po polu z **nożem do masła** w skrzydle
i kraje spadające pieczywo oraz masło, zanim uderzą o ziemię. Głowę trzymają
**trzy szwy** — każdy nieupilnowany upadek zrywa jeden z nich. Zgniłe jajko
kusi, żeby je przeciąć, ale to też kosztuje szew. Gdy szwy puszczą, głowa
odpada i gra się kończy.

## Jak uruchomić

Bez instalacji i bez budowania — wystarczy otworzyć `index.html` w przeglądarce:

```powershell
Start-Process .\index.html
```

## Zasady

- **Pieczywo** (chleb) — przecięcie: `+10` punktów.
- **Masło** — przecięcie: `+15` punktów.
- **Zgniłe jajko** — lepiej nie tykać; przecięcie zrywa szew. Samo upadnie
  bez kary.
- **Upadek** pieczywa lub masła na ziemię — zrywa jeden szew.
- **Seria** — cięcia w odstępach do 1,6 s budują serię; każdy stopień serii
  daje `+5` punktów do cięcia.
- **Rekord** zapisuje się w `localStorage`.
- Poziomy rosną z czasem (spadki są szybsze i częstsze, maks. 8 poziomów).

## Sterowanie

- Mysz / palec — kurczak idzie za wskaźnikiem.
- `A` / `D` lub `←` / `→` — ruch klawiaturą.
- `Spacja` lub kliknięcie / dotknięcie pola — zamach nożem do masła.
- `P` / `Esc` — pauza; `Enter` / `Spacja` — start i powtórka.
- Ikona głośnika — dźwięk włącz/wyłącz; `Od nowa` — powrót do ekranu startu.

## Pliki

| Plik         | Zawartość                                                        |
| ------------ | ----------------------------------------------------------------- |
| `index.html` | struktura: HUD, pole gry, kurczak (inline SVG), nakładka, stopka   |
| `styles.css` | wygląd: nocne pole, kurczak, spadające rzeczy, efekty, nakładki   |
| `game.js`    | logika: spadanie, cięcie, punkty, szwy, dźwięki, animacje         |
| `kurczak.svg`| samodzielna grafika bohatera (wektor, przezroczyste tło)           |

## Co łatwo zmienić

W `game.js`, na początku pliku:

- `SZWY_START` — ile szwów (żyć) trzyma głowę.
- `FALL_BASE`, `FALL_PER_LEVEL`, `SPAWN_START`, `SPAWN_MIN` — tempo spadania.
- `LEVEL_TIME`, `LEVEL_MAX` — kiedy i jak bardzo gra przyspiesza.
- `COMBO_WINDOW`, `COMBO_BONUS` — okno i wartość serii.
- `ITEMS` — punkty, rozmiary i częstość (wagi) pieczywa, masła i jajek.
- `HIT_X`, `HIT_Y`, `HIT_R` — zasięg noża (we współrzędnych sprite'a).

## Tryby testowe (parametry URL)

- `?auto=play` — gra startuje od razu.
- `?auto=slice` — bot celuje w spadające rzeczy i macha nożem (test cięcia).
- `?auto=dead` — natychmiastowy game over (test odpadającej głowy).
- `&ff=<sekundy>` — synchroniczne przewinięcie symulacji, np. `?auto=slice&ff=7`.
