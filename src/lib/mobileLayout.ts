// Keep short, ultrawide phones on the mobile UI without catching desktop windows.
const touchLandscape = '(orientation: landscape) and (hover: none) and (pointer: coarse)'
export const mobileLayout = [
  '(max-width: 768px)',
  `(max-width: 960px) and ${touchLandscape}`,
  `(max-height: 500px) and ${touchLandscape}`,
].join(', ')
