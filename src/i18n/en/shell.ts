export const shell = {
  // Sidebar
  'nav.main': 'Main',
  'nav.scan': 'Scan',
  'nav.review': 'Review',
  'nav.large': 'Large files',
  'nav.chats': 'Chat files',
  'nav.uninstall': 'Uninstall apps',
  'nav.history': 'History',
  'nav.settings': 'Settings',
  'nav.about': 'About',
  'nav.startupDisk': 'Startup disk',
  'nav.free': ' free',
  'nav.of': 'of {size}',
  'nav.readingDisk': 'Reading disk…',
  'nav.diskUsed': 'Disk used',
  'nav.cpu': 'CPU {value}',
  'nav.memory': 'Memory {value}',

  // Header
  'header.updateAvailable': 'Sweep {version} is available',
  'header.updateTo': 'Update to {version}',

  // App: empty cleanup state

  // Scan view
  'scan.reviewBadge': 'Review',
  'scan.reviewBadgeTitle': 'Some items need your confirmation. They are not selected automatically.',
  'scan.comingLater': 'Coming later',
  'scan.fdaTitle': 'Sweep cannot see some protected folders',
  'scan.fdaBody': 'Without Full Disk Access, macOS hides folders like iPhone backups, the Trash and Safari data, so they may be missing from the results. Allow Sweep in Privacy and Security, then quit and reopen Sweep.',
  'scan.openPrivacy': 'Open Privacy Settings',
  'scan.checkAgain': 'Check again',
  'scan.projectsFolder': 'Projects folder',
  'scan.choose': 'Choose…',
  'scan.pickError': 'Could not open the folder picker: {error}',
  'scan.inProjects': 'In your projects',
  'scan.inProjectsHint': 'Build folders found under the projects folder. Folders with files tracked by git are never removed.',
  'scan.onThisMac': 'On this Mac',
  'scan.onThisMacHint': 'Caches outside your projects, in your home folder and ~/Library.',
  'scan.allOff': 'Turn all off',
  'scan.allOn': 'Turn all on',
  'scan.scan': 'Scan',
} as const;
