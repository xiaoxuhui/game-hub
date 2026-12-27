// Included verbatim in the local preview. Keep these functions self-contained.
export function longSession(text) {
  if (!text) return false;
  try {
    const save = JSON.parse(text);
    return save?.session?.steps > 256 || save?.checkpoint?.session?.steps > 256;
  } catch {
    // The upstream decoder reports and protects damaged saves.
    return false;
  }
}

export function migrateHub(storage, keys, isLong) {
  const get = key => storage.getItem(key);
  if (get(keys.auto) !== null || get(keys.legacy) !== null) return;
  const auto = ['lambda-lab-hub-v4', 'lambda-lab-hub-v3', 'lambda-lab-v2',
    'lambda-lab-hub-legacy-v4', 'lambda-lab-hub-legacy-v3', 'lambda-lab-v1'];
  const cp = ['lambda-lab-hub-checkpoint-v4', 'lambda-lab-hub-checkpoint-v3', 'lambda-lab-checkpoint-v2'];
  let prefix = '';
  const first = names => {
    for (const name of names) {
      const value = get(prefix + name);
      if (value !== null) return value;
    }
    return null;
  };
  // Follow only active workspaces. A stale, unrelated recovery slot must
  // not take precedence over the user's primary short session.
  for (let index = 0; index < 16; index++) {
    if (![...auto, ...cp, 'lambda-lab-hub-journal-v4', 'lambda-lab-hub-journal-v3']
        .some(key => isLong(get(prefix + key)))) break;
    const next = 'lambda-hub-safe-workspace-v1.' + index + '.';
    if (![...auto, ...cp].some(key => get(next + key) !== null)) break;
    prefix = next;
  }
  const current = first(auto), checkpoint = first(cp);
  const copied = [];
  try {
    if (checkpoint !== null && get(keys.checkpoint) === null &&
        !get(prefix + 'lambda-lab-hub-c5-checkpoint-tombstone-v1')) {
      storage.setItem(keys.checkpoint, checkpoint);
      copied.push([keys.checkpoint, checkpoint]);
    }
    if (current !== null) storage.setItem(keys.auto, current);
  } catch (error) {
    for (const [key, value] of copied) if (get(key) === value) storage.removeItem(key);
    throw error;
  }
}
