// Runs before first paint so a saved colour theme never flashes the default.
try {
  const theme = localStorage.getItem('pinpop:theme');
  if (theme) document.documentElement.dataset.theme = theme;
} catch {
  // storage blocked: keep the default theme
}
