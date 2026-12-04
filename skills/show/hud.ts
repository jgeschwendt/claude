// The daemon's hud child: hud's standalone server (SHOW_HUD, its argv this script's own) in a process that ends when
// the daemon's end of its stdin closes, so a daemon killed outright leaves no hud holding the port.
const { SHOW_HUD } = Bun.env;
const orphaned = Bun.stdin.bytes();

await import(String(SHOW_HUD));
await orphaned;
process.kill(process.pid, 'SIGTERM');
