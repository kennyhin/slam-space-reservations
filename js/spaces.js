// ============================================================
// spaces.js — shared dynamic location loader
// ============================================================

const SpaceStore = {
  async loadPublic(token) {
    if (!token) return CONFIG.SPACES || [];
    try {
      const url = CONFIG.SCRIPT_URL +
        '?action=getSpaces' +
        '&token=' + encodeURIComponent(token);
      const res = await fetch(url);
      const json = await res.json();
      if (json.error || !Array.isArray(json.spaces)) return CONFIG.SPACES || [];
      CONFIG.SPACES = json.spaces;
    } catch(e) {}
    return CONFIG.SPACES || [];
  },

  async loadAdmin(adminSession) {
    if (!adminSession || !adminSession.email) return CONFIG.SPACES || [];
    try {
      const url = CONFIG.SCRIPT_URL +
        '?action=getSpaces' +
        '&adminKey=' + encodeURIComponent('slam123') +
        '&adminEmail=' + encodeURIComponent(adminSession.email);
      const res = await fetch(url);
      const json = await res.json();
      if (json.error || !Array.isArray(json.spaces)) return CONFIG.SPACES || [];
      CONFIG.SPACES = json.spaces;
    } catch(e) {}
    return CONFIG.SPACES || [];
  },

  async loadLocationSettings(adminSession, locationPin) {
    if (!adminSession || !adminSession.email || !locationPin) return null;
    try {
      const url = CONFIG.SCRIPT_URL +
        '?action=getSpaceSettings' +
        '&adminKey=' + encodeURIComponent('slam123') +
        '&adminEmail=' + encodeURIComponent(adminSession.email) +
        '&locationPin=' + encodeURIComponent(locationPin);
      const res = await fetch(url);
      const json = await res.json();
      if (json.error || !Array.isArray(json.spaces)) return { error: json.error || 'Could not load locations.' };
      CONFIG.SPACES = json.spaces.map(space => ({
        id: space.id,
        label: space.label,
        color: space.color,
        calendarId: space.calendarId || '',
        notificationEmails: space.notificationEmails || ''
      }));
      return CONFIG.SPACES;
    } catch(e) {}
    return { error: 'Could not load locations.' };
  },

  syncMaps(targetColors, targetNames) {
    if (targetColors) Object.keys(targetColors).forEach(key => delete targetColors[key]);
    if (targetNames) Object.keys(targetNames).forEach(key => delete targetNames[key]);
    (CONFIG.SPACES || []).forEach(space => {
      if (targetColors) targetColors[space.id] = space.color || '#888B8D';
      if (targetNames) targetNames[space.id] = space.label || space.id;
    });
  },

  color(spaceId) {
    const space = (CONFIG.SPACES || []).find(s => s.id === spaceId);
    return space ? space.color : '#888B8D';
  },

  label(spaceId) {
    const space = (CONFIG.SPACES || []).find(s => s.id === spaceId);
    return space ? space.label : spaceId;
  },
};
