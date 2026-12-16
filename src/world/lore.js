// Story rooms (the kit's Story type): each holds a lore stone with a few lines about the citadel.
// [m] A level gets every essential entry of its biome, then one weighted pick by rarity:
// common 100, rare 25, legendary 3 (struct.js addStory). Read stones are remembered across runs
// (meta.lore), and the pause map counts them.

export const LORE_WEIGHT = { common: 100, rare: 25, legendary: 3 };

export const LORE = {
  undercroft: [
    { id: 'uc_shelves', rarity: 'common', title: 'A shelf tag', text: 'Row nine, rack four. Drowned in the spring flood, claimed by no one. Keep dry. Keep counted.' },
    { id: 'uc_tally', rarity: 'common', title: 'Scratches on the wall', text: 'Forty marks, then a bell drawn badly, then forty more. Someone kept time by the tolls until they stopped counting.' },
    { id: 'uc_keeper', rarity: 'rare', title: 'The keeper\'s note', text: 'They do not stay shelved. Each toll, one more sits up. I have asked the Bellfounder to ring softer. She laughed.' },
    { id: 'uc_first', rarity: 'legendary', title: 'A name, carved deep', text: 'The first sexton\'s name is here, under the moss. It is yours. The letters are older than the bell.' },
  ],
  rookery: [
    { id: 'rk_nest', rarity: 'common', title: 'A nest of brass', text: 'The rooks line their nests with bell filings. They hatch already ringing.' },
    { id: 'rk_watch', rarity: 'common', title: 'A watchman\'s post', text: 'Report: nothing on the walls tonight. Report: nothing again. Report: the nothing is closer.' },
    { id: 'rk_wind', rarity: 'rare', title: 'Wind chimes', text: 'Every gap in the wall-walk has a chime hung in it, so the guards know which way the wind comes. It comes from the bell.' },
    { id: 'rk_flight', rarity: 'legendary', title: 'A feather pinned to stone', text: 'One rook once flew out past the last wall. The others have been ringing for it ever since.' },
  ],
  sump: [
    { id: 'sp_drain', rarity: 'common', title: 'A drain grate', text: 'Stamped on the iron: WHAT THE CITY FORGETS COMES HERE. Below it, smaller: so do we.' },
    { id: 'sp_brine', rarity: 'common', title: 'A salt-crusted ledger', text: 'Brine rises one hand a year. The ledger stops when it reaches the desk.' },
    { id: 'sp_spore', rarity: 'rare', title: 'Spore-writing', text: 'The mould here grows in lines. Read slowly, it is a hymn. Read quickly, it is a warning.' },
    { id: 'sp_root', rarity: 'legendary', title: 'A root through the wall', text: 'The great root drinks from the sump and climbs toward the bell. Whatever it reaches, it will wake.' },
  ],
  chandlery: [
    { id: 'ch_vat', rarity: 'common', title: 'A cold wax vat', text: 'Ten thousand candles for ten thousand tolls. Every one lit, every one counted, every one out by dawn.' },
    { id: 'ch_wick', rarity: 'common', title: 'Wick-cutter\'s rhyme', text: 'Trim it short and burn it fast; trim it long and make it last. Trim it never: it will last forever.' },
    { id: 'ch_saint', rarity: 'rare', title: 'A wax saint', text: 'Poured in the shape of the first sexton, then melted, then poured again. The face never comes out the same.' },
    { id: 'ch_flame', rarity: 'legendary', title: 'A candle that does not burn down', text: 'It was lit at the first toll. The chandlers say that when it goes out, the bell will finally be quiet.' },
  ],
  gallows: [
    { id: 'gw_debt', rarity: 'common', title: 'A debtor\'s placard', text: 'OWED: one toll, rung late. PAID: in full.' },
    { id: 'gw_rope', rarity: 'common', title: 'Coiled rope', text: 'Bell rope and gallows rope come from the same mill. The mill does not ask which.' },
    { id: 'gw_ledger', rarity: 'rare', title: 'The walk\'s ledger', text: 'Every name on the walk is written twice: once when they came, once when they were rung out. Some have only one entry.' },
    { id: 'gw_sky', rarity: 'legendary', title: 'A view of the bell', text: 'From the end of the walk you can see the Great Bell move. It is not swinging. It is breathing.' },
  ],
  foundry: [
    { id: 'fd_mould', rarity: 'common', title: 'A cracked mould', text: 'A bell cast wrong rings wrong forever. This one was broken before it could learn a note.' },
    { id: 'fd_shift', rarity: 'common', title: 'Shift board', text: 'Day shift: none. Night shift: none. Brass shift: all of them.' },
    { id: 'fd_maker', rarity: 'rare', title: 'The founder\'s mark', text: 'Every bell here bears her mark, and every mark is a little more worn. She is making the same bell over and over.' },
    { id: 'fd_heart', rarity: 'legendary', title: 'A brass heart', text: 'Cast hollow, tuned to the Great Bell. Hold it close and it rings when you are near the way out.' },
  ],
  reliquary: [
    { id: 'rq_glass', rarity: 'common', title: 'A saint under glass', text: 'Saint of Patience. The glass has fogged from the inside.' },
    { id: 'rq_keeper', rarity: 'common', title: 'Keeper\'s rota', text: 'Dust the saints. Count the saints. If the count is higher, do not tell anyone.' },
    { id: 'rq_relic', rarity: 'rare', title: 'An empty case', text: 'The label reads THE CLAPPER. The case was opened from within.' },
    { id: 'rq_vow', rarity: 'legendary', title: 'A vow in gold leaf', text: 'We will keep the bell ringing until there is no one left to hear it. Then we will keep it ringing for ourselves.' },
  ],
  weir: [
    { id: 'wr_gauge', rarity: 'common', title: 'A water gauge', text: 'The river is taught to wait. It has been waiting since the second toll and it is losing patience.' },
    { id: 'wr_sluice', rarity: 'common', title: 'Sluice orders', text: 'Open on the toll. Close on the echo. Never open on the silence.' },
    { id: 'wr_drowned', rarity: 'rare', title: 'A drowned bell', text: 'They sank a bell in the weir to hush the river. Now the river rings.' },
    { id: 'wr_source', rarity: 'legendary', title: 'Map of the source', text: 'Followed up far enough, the river comes from the Belfry Crown. It is the bell\'s own sweat.' },
  ],
  scriptorium: [
    { id: 'sc_copy', rarity: 'common', title: 'An unfinished copy', text: 'Hymn ten thousand and one. The scribe stopped at the word that means quiet.' },
    { id: 'sc_ink', rarity: 'common', title: 'Ink pot', text: 'The ink is ground brass and lamp black. Every hymn here is written in the bell.' },
    { id: 'sc_index', rarity: 'rare', title: 'The index', text: 'Every hymn the bell has rung, by date. The last page is today\'s. The ink is still wet.' },
    { id: 'sc_blank', rarity: 'legendary', title: 'A blank page', text: 'Kept under lock, never to be copied: the hymn the bell has not yet rung. The page is warm.' },
  ],
  bellframe: [
    { id: 'bf_stair', rarity: 'essential', title: 'The last stair', text: 'Above here, the Hierophant rings. Every sexton who came this far left a mark on this step. There is room for one more.' },
    { id: 'bf_timber', rarity: 'common', title: 'A timber brace', text: 'Each beam carries a date. The oldest beam carries the newest date.' },
    { id: 'bf_rope', rarity: 'common', title: 'A frayed bell rope', text: 'It was cut once. It grew back.' },
    { id: 'bf_crown', rarity: 'rare', title: 'A sketch of the Crown', text: 'The Great Bell has no clapper. It is rung from inside.' },
    { id: 'bf_end', rarity: 'legendary', title: 'A sexton\'s last entry', text: 'I rang it out. The quiet lasted a breath. Then I heard my own name, tolled, far below.' },
  ],
};

export const LORE_BY_ID = Object.fromEntries(Object.values(LORE).flat().map((l) => [l.id, l]));
export const LORE_TOTAL = Object.keys(LORE_BY_ID).length;
