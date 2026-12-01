# Clank! — browser multiplayer

A browser implementation of **Clank! A Deck-Building Adventure** (base game) with a Node.js
server. Players join from any device on the LAN, or over the internet with port forwarding.

## Run

```bash
npm install
npm start
```

Open `http://localhost:3000`. The server prints LAN URLs such as `http://192.168.1.20:3000`;
other players open that URL, or the share link shown in the waiting room (`/?g=CODE`).

- **LAN:** anyone on the same network can open the LAN URL.
- **Internet:** forward TCP port 3000 on your router to the host machine and share
  `http://<your-public-ip>:3000`. Set a different port with `PORT=8080 npm start`.
- Reloading the page or losing the connection keeps your seat (per browser tab; a "Rejoin" button
  appears if you open the game link in a new tab).

## Learn to play

**🎓 Learn to play** on the main menu starts a private practice game against one easy, patient bot
(`server/game/tutorial.js`). **How to Play** is a whole game taught step by step: your opening
hands are stacked so the first two turns teach Skill, Boots, Clank! and buying, and later steps cover
the bot's turn, artifacts, escaping and reshuffles. Optional lessons switch on one modifier each
(Dragon Presence, Cave-ins, Flooded rooms, Mine carts, Darkness) with its add-on. They open with a
short explanation, and the dungeon is stocked so you can try the new cards at once. The opening
Dungeon Row is a showcase of the add-on's cards, and the rest of the add-on comes up every other card
from the top of the dungeon deck. The Cave-ins lesson also starts with two tunnels already collapsed.
The lesson walks you through getting one of the new cards, and a tip explains each add-on card the
first time you draw it, use it or beat it. After the script ends, tips pop up the first time something new happens: a dragon
attack, a monster you can fight, a secret, a market, the Depths, an artifact, the countdown, and so on.

The overlay (`public/tutorial.js`) outlines the part of the screen it is talking about. While an
explanation is open the bot waits (the client sends `tutorialHold`). Progress survives a page
reload. Completed lessons get a tick in the lesson list. Tutorial games are hidden from the open
games list and only their owner can join them.

## Player records

Click a player (their seat in a game, or their name in the waiting room) to see their career:
win rate, games played, escape rate, average score and place, artifacts, monsters, cards
acquired, damage taken, favourite cards and recent heists. **Your record** in the tavern shows
your own. In a game, the sheet also has **Deck at a glance**: what the player's cards give per
hand of five (Skill, Boots, Swords, Gold, Draw, Clank!), as bars.

There are no accounts. Each browser keeps a random key in localStorage and the server stores
the record under a hash of it, in `data/profiles` (or `$CLANK_DATA/profiles`). Clearing the
browser's site data starts a new record. A game is recorded when it ends. Tutorials are not
recorded, and neither is a game ended by vote before anyone took an Artifact.

## Controller

Plug in any standard gamepad (Xbox, PlayStation, Switch Pro…) and press a button; a gold ring appears and the mouse cursor hides until you move the mouse again. It works on every screen: lobby, waiting room, workshop, game and dialogs.

| Button | Does |
| --- | --- |
| D-pad / left stick | Move the ring to the nearest thing in that direction (scrolls a panel at its edge) |
| A | Click it (cycles a dropdown's options) |
| B | Back / close (Esc) |
| X | Play all cards |
| Y | Show the card's or room's text |
| LB / RB | Jump between areas: players, map, Dungeon Row, your cards (switches tabs on a phone layout) |
| LT / RT | Zoom the map out / in |
| Right stick | Pan the zoomed map |
| Start | End turn |
| Back / View | Dungeon Deck list |

The ring jumps to cards as they come up: the choices in a dialog when one opens, and your new hand when it is dealt. Code: `public/gamepad.js`.

## Tests

```bash
npm test
```

Runs random-play simulations (bots take random legal actions for 2–6 players) and checks the
engine's invariants: games end, cube accounting stays consistent, deck has 100 cards.

Every test file seeds the engine's random source (`seedRandom` in `server/game/util.js`), so dungeons,
shuffles and bot choices replay exactly. A failing file prints its seed; rerun it with that seed:

```bash
SEED=12345 node --test test/rules.test.js
```

## Layout

```
server/index.js            HTTP static server + WebSocket lobby/game relay
server/game/engine.js      Game state, turn flow, movement, dragon, scoring
server/game/effects.js     Interpreter for declarative card/secret effects
server/game/board.js       Map (rooms, tunnels), rage track, constants
server/game/secrets.js     Major/Minor secret tokens (from the rulebook)
server/game/cards/*.js     Card data — see cards/README.md to add cards
public/                    Vanilla JS client (board SVG, hand, dungeon row, prompts; tutorial.js)
server/game/tutorial.js    Sets up tutorial games (one easy bot, stacked opening hand)
server/profiles-store.js   Career records (data/profiles); public/profile.js shows them
test/sim.test.js           Random-play simulation
```

## Adding cards

Cards are plain data objects (`server/game/cards/README.md`). Add an object to one of the card
files (or a new file imported in `cards/index.js`); the effect vocabulary covers resources,
choices, discard/trash, teleport, conditionals (`when`), dragon attacks, row replacement, etc.
Anything exotic can use `{ fn: (game, player, card) => ... }`.

## Lobby options

Every game uses a freshly generated dungeon and turns end automatically.

- **Dungeon**: generated each game from rules in
  `server/game/board.js` (`generateBoard`): three surface rows and four Depths rows, guaranteed
  connectivity and escape routes, hazards rolled per tunnel, features dealt from surface and
  Depths pools. Master Keys open exactly two things: the **Vault** (the 30-point artifact, often
  with a locked antechamber holding the 25-point artifact or a Major Secret) and the **Shortcut**,
  a locked passage joining a deep room directly to the surface.
  **Side passages** (one, or two on the 4-6 players map) join a room on the left edge to one on the
  right edge, round the outside of the map. Monster tunnels are fewer but hold 1-3 monsters (3 only in the Depths).
- **Spectating**: anyone can watch a game under way (the 👁 list in the tavern, or join with its code
  once it has started). Spectators see the whole map even under Darkness, every log line, and the
  dragon's path under Dragon Presence.
- **Playable dragon** (Dragon Presence → Awareness → *Playable dragon*): one player is the dragon. It
  adds a seat (4 becomes 5, 6 becomes 7), needs at least 3 players and turns Darkness on. The host picks
  who plays it, or leaves it to a random person (no bots) or a random player (bots too); it moves after
  every thief. It starts with only two cards. Each turn it picks one of five cards for its dragon deck
  (`server/game/cards/dragon-deck.js`; few give extra Moves), may play one card from a hand of three, and
  moves 1 room (2 once someone is out, +1 per dragon attack since its last turn, plus its cards). It knows
  the whole map as it was at the start but only sees changes in its room and the Depths rooms next to it,
  and sees thieves only in its own room. It never sees the surface, so it cannot watch where thieves
  come down into the Depths. It is told where Clank! is made in the Depths,
  and while it has a thief's scent it sees each tunnel they take. Finding a thief works as usual
  (a bite, Clank!, the scent) and ends its movement. It wins if the thieves average under 30 points
  (a thief lost in the Depths scores 0), and it wins alongside the Greatest Thief, if there is one.
  Once no thief is left in the Depths it can unleash its *Fury* instead of playing a card: it breathes
  fire up into a surface room it picks (blind) and each thief there takes 2 damage, so thieves heading
  out are still in danger. It is told whether it hit anyone.
  Rules in `server/game/dragon-player.js`; bots can play the dragon too.
- **Ending early**: the host can call a vote to end the game (⏹ End game). It ends once more than half
  of the people connected agree; thieves still inside then score as if they got out.
- **Turns** end automatically once all cards are played and no action remains (nothing
  affordable, nowhere to go, nothing useful to use).
- **Modifiers** (the panel beside the lobby; the host ticks any mix):
  - *Cave-ins*: every dragon attack (except the Countdown Track's) brings down a tunnel between two
    Depths rooms. Dragon attacks keep at most 6 tunnels collapsed (7 on the 4-6 players map): one more and the
    oldest rubble shifts, opening that tunnel again. Cards that cave tunnels in (Explosives and the like) can
    go past that and never reopen anything; each dragon attack afterwards clears two old ones until the
    dungeon is back at the cap. A tunnel only
    collapses if every room can still reach the exit and be reached from it, with or without a
    Master Key. Mine cart rails never collapse. A Teleport still reaches the room on the far side of a collapsed tunnel. In Darkness a collapse is only logged (and shown in the attack banner) for thieves who can see one end of the tunnel; others find the rubble when they get there, and remember it.
  - *Flooded rooms*: about a third of the Depths floods (Sunken Treasures); swimming between flooded
    rooms costs 1 extra Boot, and starting a turn underwater means reaching a dry room or taking 1 damage.
  - *Mine carts*: two or three cart tracks link rooms three or four tunnels apart and at most two rows
    apart (often one from the surface into the top of the Depths), so a ride saves a few Boots but
    never drops you from the top of the map to the bottom. A ride costs 1 Boot whatever the hazards
    and makes 2 Clank!.
  - *Darkness*: in the Depths you see your own room and the rooms next to it; rooms you have seen
    show what they held when you last saw them, the rest are blank. Bots only chase artifacts they
    have seen and explore for the rest (they still route by the true tunnel hazards).
  - *4-6 players*: seats up to six (purple and pink join the colours). The dungeon is wider, not
    deeper (1900×1000, 5–6 rooms a row, the usual four Depths rows) and holds ten artifacts: a second
    10, 15 and 20. More secret rooms (two sets of secret tokens), a second surface market and crystal cave,
    3 Master Keys, 3 Backpacks and Crowns 10/9/8/7 in the market, and half as many again of each
    Reserve card. The rage track is one space longer (2 2 3 3 3 4 4 5), the dragon bag holds 24 black
    cubes (27 with six thieves), and the dungeon deck gets one more copy of its six best Boots cards
    (most Boots, then cheapest: in the base deck Boots of Swiftness, Dead Run, Move Silently, Rebel
    Scout, Brawn vs. Boots and Flying Carpet). Footprint tunnels are rarer on the
    big map, so it holds about as many as a normal map (about 8): the extra size is real distance.
    These numbers come from bot sims (thousands of games per setting) tuned so that five or six
    thieves escape, get lost, take dragon damage and score about as in a 4-player base game; a fifth
    Depths row, a 9–10 space track, more black cubes and extra Skill or Swords cards all scored worse. Starting Clank! by seat is 3 2 1 1 0 for five and 3 2 2 1 1 0 for six. With
    fewer than five players, one artifact room per missing player is removed (at most three).
    Unticking it is refused while more than four are seated.
- **Secrets** (`server/game/secrets.js`): the rulebook's tokens are always in. *Extra secrets* (off by
  default, under Modifiers) shuffles in generic extras: Jeweled Idol (5 pts), Elixir of Might, Scroll
  of Recall, Hoard Pile (Major); Scroll of Blinking, Muffling Draught, Silver Ring (2 pts), Lucky Charm (Minor).
  Each modifier and Dragon Presence adds its own tokens automatically when on — Flooded rooms: Sunken
  Crown, Draught of Gills, Pearl, Air Bladder; Cave-ins: Blasting Powder, Miner's Pick, Gold Vein; Mine
  carts: Old Track Map, Cart Oil; Darkness: Cartographer's Map, Glowstone; Dragon Presence: Dragon
  Scale, Scent-Masking Salve, Scrying Shard. Secret rooms draw from the whole pool, so more tokens
  dilute rather than add rooms. A token's `pool` field says which games it is in.
- **Deck and add-ons**: the host picks one deck (a full dungeon deck: the base game, or *Middle-earth*,
  120 cards from The Hobbit and The Lord of the Rings whose cards name each other: Elrond reforges the
  Shards of Narsil into Andúril, the Balrog brings down a tunnel and returns Gandalf as the White, the
  Nazgûl keep coming back unless Éowyn or Glorfindel is in play; its map sits over a photo of New Zealand's
  Hollyford Valley, public domain, by Pseudopanax on Wikimedia Commons) and
  ticks any number of add-ons, whose cards are shuffled in (the whole dungeon deck holds at most 200
  cards; a card in several packs adds up its copies). Built-in add-ons: *Sunken Treasures* (turns on
  Flooded rooms) and three small sets for the optional rules: *Dragon Presence* (lose the
  dragon's scent, see its path), *Mine Carts* (quiet cart rides) and *Cave-ins* (clear rubble
  to reopen collapsed tunnels, blast a tunnel of your choice with Explosives (bought and used only in the Depths) or any tunnel on the map with a Demolition Charge, or
  Enrage the dragon to bring two down; dig through rubble with Mole Gloves, earn gold from it with the
  Salvager, and more) and *Darkness* (Light shows the rooms around a room next to
  you; Reveal cards show where one unexplored Fountain, Market, artifact or the Monkey Shrine lies). Each pack's settings (edited in the Workshop) say which modifiers it
  switches on and whether it switches Dragon Presence on; the host can still change them, and
  unticking an add-on switches off only what nothing else asks for.

Every card in hand must be played before a turn can end. Players may postpone a card's choice
dialog ("Decide later") to play other cards first; postponed choices lapse at end of turn.
A choice of rooms (Light, Explosives, taking a secret from next door) is made by clicking a glowing
room on the map. A postponed choice that depends on where you stand (those, and options that need a
flooded room) is rebuilt from the room you are in when you take it up again.

## Rules implemented

Full turn structure, dungeon row refill with dragon attacks (once per refill), Danger,
Arrive/Acquire/Use/Defeat text, Reserve (Mercenary/Explore/Secret Tome/Goblin), tunnels
(footprints, monsters, locks, one-way), Crystal Caves, Fountains of Healing, Market (7 gold:
Master Key, Backpack, Crowns 10/9/8), Monkey Idols, Major/Minor secrets, artifacts & rage track
(2 2 3 3 4 4 5, start space by player count, artifacts removed for 2–3 players, or 2–4 on the 4-6 players map), negative Clank!,
running out of cubes, knock-out/rescue rules, Mastery token (20), Countdown Track
(+1/+2/+3 cube attacks, then everyone remaining is knocked out), tie-break by artifact value.

Picking up secrets and Monkey Idols happens automatically on entering a room (one per entry);
artifacts are taken with a button, as per the updated FAQ rule.

## Computer players

The host can press **Add computer player** in the lobby to fill a seat with an AI thief
(`server/game/ai.js`). It is a hand-written strategy rather than a trained neural network. Bots
act about once every 0.85 seconds so you can watch them. Set the `BOT_DELAY` environment
variable, in milliseconds, to change that. They pause while no human is connected. Once every
person is out of the dungeon (escaped or knocked out), the bots play out the rest of the game at
simulation speed and everyone goes straight to the results (not in tutorials).

Each bot is dealt a play style, and a table gets a mix:

| Style | Plays like |
|---|---|
| Reckless raider | Buys boots, grabs the first artifact worth 10+ and runs, ignores wounds |
| Patient deck-builder | Stays near the entrance for a round or two buying cards, likes point cards |
| Steady thief | Weighs artifact value against distance and danger |
| Greedy delver | Saves gold for a backpack (planning a market trip), then goes deep for two big artifacts; ignores rage and rivals escaping until badly hurt |

The lobby's **Bots** setting picks the difficulty for all of them. Medium is the baseline.
Easy misjudges cards and wounds, sometimes skips good buys, and grabs the first artifact it
finds. Hard detours past secrets, idols and markets, avoids artifacts a rival will reach first,
and reaches slightly deeper. In bot-only simulations Hard wins about a third more often than
Medium, and Easy rarely wins.

The second Bots setting sets the pace. **Reckless** deals raiders, steady thieves and greedy
delvers and pushes them to grab the nearest artifact and run. **Patient** deals deck-builders,
steady thieves and greedy delvers. They head down early, detour past secrets, idols and markets,
walk far for big artifacts, and once they hold one they keep looting nearby rooms (the depths
first, until round 16) as long as nobody has escaped, they have under 5 damage and the dragon's
rage is below 7. **Mixed** (the default)
deals all four styles. In 3-bot simulations, games last about 5.7 rounds on Reckless, 7 on Mixed
and 14.5 on Patient.
Changing the pace re-deals the styles of bots already in the lobby.

## Accuracy notes

Rules, secret tokens and market items follow the official rulebook and FAQ. The dungeon-deck
card stats (`server/game/cards/*.js`) and the board layout (`server/game/board.js`) were
reconstructed from memory and reviews, not from an official card list, so some costs, point
values, quantities, and the exact room graph may differ from the physical game. Both are plain
data files — correct a card by editing one line.

Which cards carry the Dragon Attack symbol (`dragon: true`) is also a best guess: 25 of the
100 dungeon cards have it, mostly the strong buys plus the Ogre, Overlord and Cave Troll. Toggle
the flag on any card to match your copy of the game.

## Art

`public/assets/` holds original artwork generated for this project (room tiles, card-kind
illustrations, lobby background, dragon icon). The full-resolution sources are in
`design/art-src/`.
No official Clank! card artwork is used: that art is copyrighted by Dire Wolf Digital / Renegade
Game Studios and is not redistributable.
