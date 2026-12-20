// Runs before first paint so a saved look (style, mode, colours) never flashes the default.
try {
  const root = document.documentElement;
  const look = JSON.parse(localStorage.getItem('pinpop:look') || 'null');
  if (look && look.dark && look.light) {
    const light = look.mode === 'light' || (look.mode === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.style = String(look.style || 'pulse');
    root.dataset.mode = light ? 'light' : 'dark';
    root.dataset.motion = look.motion === 'calm' ? 'calm' : 'full';
    root.style.colorScheme = light ? 'light' : 'dark';
    for (const [name, value] of Object.entries(light ? look.light : look.dark)) {
      if (name.startsWith('--')) root.style.setProperty(name, String(value));
    }
  }
} catch {
  // storage blocked: keep the default look
}
