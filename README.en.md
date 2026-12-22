# Snake Arena

[Türkçe](README.md) · Player guide: [ABOUT.en.md](ABOUT.en.md) · [ABOUT.tr.md](ABOUT.tr.md)

![Snake Arena](game/assets/cover.webp)

A real-time multiplayer snake game for [game.cayadev.com](https://game.cayadev.com), in Turkish and English. No dependencies: plain HTML, CSS and JavaScript modules, canvas rendering and WebAudio sound.

## Modes

- **Classic:** 15 levels. Eat enough food to open the exit gate, then slide through. Walls, pillars, open edges and corner portals. Three lives; clear a level without losing one for three stars.
- **Arena:** against 1–7 bots (easy, medium, hard) or two players on one device. Free-for-all or teams, six maps, 2/3/5 minutes.
- **Online:** rooms for up to 8 players (through the site lobby: public rooms, private rooms by code, quick join, spectators, chat). Join mid-round; if the host leaves, the game carries on where it was.
- **Daily challenge:** the same map and twist for everyone each day (gold rush, speedy day, power day, portal day, tight squeeze). Two minutes, one life, a daily streak.
- **Endless:** open edges, faster every five bites.

## Rules

- Hitting a wall, another snake or your own body is fatal. When a snake's head hits your body, the takedown (100 + 4 × its length) is yours.
- Head-on, the longer snake wins; equal snakes both die. The same goes for heads swapping cells.
- Dead snakes turn into food. In the arena you respawn after three seconds with two seconds of protection.
- Boosting (hold) is 1.7× faster but drops a segment every 0.4 seconds.
- In Teams mode teammates pass through each other; team scores are summed at the end.
- **Power-ups:** Speed (6 s), Shield (survive one crash, bounce off walls), Ghost (5 s through snakes), Magnet (8 s, pulls nearby food), Double points (10 s).
- Golden food gives 50 points and three segments, and disappears quickly.

## Controls

| | Player 1 | Player 2 (same device) |
|---|---|---|
| Direction | Arrow keys (also WASD when alone) | WASD |
| Boost | Space, Shift, Enter (Enter or right Shift with two players) | Space or left Shift |
| Pause | Esc, P | |

Gamepad: d-pad or left stick, A / RT to boost, Start to pause. Phone: swipe; on-screen arrows can be turned on in Settings, and a boost button appears in the arena.

## Skins and achievements

15 skins (scaled, plain, spotted, banded, striped, starry, glowing and rainbow patterns). Eight unlock with achievements: Neon (win an arena round), Zebra (Classic level 5), Tiger (50 takedowns), Galaxy (3-day daily streak), Rainbow (length 100), Ice (use all five power-ups), Lava (10 golden food), Royal gold (all 15 levels). 18 achievements, 5 leaderboards (classic, endless, arena, longest, daily streak). The profile goes to cloud save for signed-in players.

## Multiplayer design

The site's room server only relays messages; game logic runs on the room host (`game/js/net.js`):

- The host runs the simulation at 20 ticks per second and sends everyone else 10 full snapshots per second (bodies compressed as head + direction runs, about 2 KB with 8 snakes).
- Players only send their direction and boost to the host. Clients draw the latest snapshot with interpolation.
- Every second the host writes the state into the room state (`arena`). If the host leaves, the SDK hands hosting to the next player, who carries on from that record with the same random-number state.
- If the lobby picked the room mode (free-for-all / teams), the team setting is locked to it.

## Development

```bash
node tools/serve.js          # http://localhost:8080/game/
npm test                     # all tests
node tools/validate.js       # check cayagame.json
python3 tools/make-images.py # icon, cover, avatar and achievement badges (Pillow)
```

Outside the site the SDK runs standalone: guest player, local saves and a test room between tabs of the same browser. `?sdk=offline` tries the SDK-less fallback (no online play).

Tests (`node --test`): simulation rules (collisions, head-on, teams, power-ups, classic exit, resuming exactly from a snapshot), reachability of all 15 levels and a year of daily maps, profile and achievements, a three-player room with the real CaYaGame SDK (late join, host handover, round end, next round), a UI run in a tiny DOM, and `cayagame.json`. The SDK and site validator come from a `GameCaYaDev-System` clone next to this repo (or `CAYAGAME_SDK`, `GAMECAYADEV_DIR`); without it those tests are skipped.

## License

MIT, see [LICENSE](LICENSE). Font: Geist (Vercel), SIL Open Font License 1.1 ([game/assets/fonts/OFL-Geist.txt](game/assets/fonts/OFL-Geist.txt)). All graphics and sounds are generated in code.
