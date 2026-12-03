/** Existing /api/settings shape, with only the requested editor's values. */
export function settingsSavePayload(saved, section, drafts) {
  const fields = ['id', 'label', 'role', 'txSubtype', 'txAudioMode', 'txDestination', 'tokenEnv', 'guildId', 'voiceChannelId', 'enabled'];
  const bots = section === 'bots' ? drafts.bots : saved.bots.map(bot => ({
    ...Object.fromEntries(fields.filter(key => Object.hasOwn(bot, key)).map(key => [key, bot[key]])), token: '',
  }));
  return { bots, ...(section === 'app' ? { operator: { port: drafts.port } }
    : section === 'access' ? { operator: { lanAccess: drafts.lanAccess } } : {}) };
}
