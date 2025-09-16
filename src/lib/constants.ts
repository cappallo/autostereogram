export const PUZZLE_SOURCES = [
  { value: "up", label: "Uploads" },
  { value: "atl", label: "Atlantic" },
  { value: "club", label: "Crossword Club" },
  { value: "lat", label: "Los Angeles Times" },
  { value: "latm", label: "Los Angeles Times Mini" },
  { value: "nd", label: "Newsday" },
  { value: "nyt", label: "New York Times" },
  { value: "nytm", label: "New York Times Mini" },
  { value: "pop", label: "Daily Pop" },
  { value: "pzm", label: "Puzzmo" },
  { value: "sdp", label: "Simply Daily Puzzles" },
  { value: "sdpc", label: "Simply Daily Puzzles Cryptic" },
  { value: "sdpq", label: "Simply Daily Puzzles Quick" },
  { value: "tny", label: "The New Yorker" },
  { value: "uni", label: "Universal Crossword" },
  { value: "usa", label: "USA Today" },
];

export const ROOM_NAMES = ["lakeside", "atrium", "alcove", "parlor", "nook", "hearth", "vault", "turret", "grove", "glade", "cove", "ridge", "hollow", "ember", "frost", "mist", "dawn", "dusk", "sage", "amber", "ivory", "onyx", "jade", "coral", "azure", "crimson", "violet"];
export const DEBUG_PREFIX = '[DEBUG]';
export const ROOM_STORAGE_KEY = 'bossword-room';
export const CUSTOMIZE_LONG_PRESS_DELAY = 400;

  // Long press detection - configurable parameters
export const CROSSWORD_LONG_PRESS_DELAY = 400; // Duration in milliseconds for long press
export const CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD = 20; // Movement threshold in pixels to cancel long press
