export function getSampleGitHubData(username) {
  const weeks = [];
  const end = new Date('2026-12-15T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7 - end.getUTCDay());

  const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  let totalContributions = 0;

  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start);
      cur.setUTCDate(start.getUTCDate() + w * 7 + d);
      if (cur > end) break;

      const seed = (w * 31 + d * 17 + 7) % 19;
      let count = 0;
      // Create a realistic sample longest streak around weeks 35-38
      if (w >= 35 && w <= 37) {
        count = (seed % 6) + 2;
      } else if (w === 52 && d <= end.getUTCDay()) {
        count = 3;
      } else if (seed > 8) {
        count = (seed % 7) + 1;
      }

      totalContributions += count;
      const levelIndex = count === 0 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4;
      contributionDays.push({
        date: cur.toISOString().slice(0, 10),
        contributionCount: count,
        contributionLevel: levels[levelIndex],
      });
    }
    if (contributionDays.length > 0) {
      weeks.push({ contributionDays });
    }
  }

  return {
    isSample: true,
    login: username,
    followers: 3,
    stats: {
      commits: 184,
      prs: 22,
      issues: 9,
      stars: 7,
      repos: 8,
    },
    languages: [
      { name: 'Python', size: 420000 },
      { name: 'TypeScript', size: 280000 },
      { name: 'C++', size: 150000 },
      { name: 'Dart', size: 95000 },
      { name: 'JavaScript', size: 55000 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
  };
}
