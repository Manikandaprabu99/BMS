// Runs before first paint so a saved colour theme never flashes the default.
try {
  const root = document.documentElement;
  const theme = localStorage.getItem('pinpop:theme');
  if (theme) root.dataset.theme = theme;
  if (theme === 'custom') {
    const tokens = JSON.parse(localStorage.getItem('pinpop:tokens') || '{}');
    for (const [name, value] of Object.entries(tokens)) {
      if (name.startsWith('--')) root.style.setProperty(name, String(value));
    }
  }
} catch {
  // storage blocked: keep the default theme
}
