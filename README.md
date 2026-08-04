# Glow Scoop

Glow Scoop is a small dependency-free HTML5 canvas prototype about a tiny glowing deep-sea creature. Turn on your glow to lure prey, eat enough to keep your energy up, and hide before the abyss notices.

## Run

```powershell
python -m http.server 5173 --bind 127.0.0.1
```

Then open `http://127.0.0.1:5173/`.

## Controls

- Move: `WASD` or arrow keys
- Toggle glow: `Space`
- Dash: `Shift`
- Mobile: use the on-screen Glow and Dash buttons

## Project Notes

- No package install is required.
- Game state and upgrades are saved in browser `localStorage`.
- The prototype uses canvas for the playfield and DOM for HUD/menu UI.
