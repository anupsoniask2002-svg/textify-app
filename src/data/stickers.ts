export interface StickerDef {
  id: string;
  label: string;
  bg: string;
  accent: string;
  svg: string;
}

export const TEXTIFY_STICKERS: StickerDef[] = [
  {
    id: 'wave',
    label: 'Hey!',
    bg: '#FCEBD8',
    accent: '#EF8826',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FCEBD8"/><circle cx="60" cy="60" r="44" fill="#FFFFFF" stroke="#501B00" stroke-width="5"/><circle cx="46" cy="54" r="5" fill="#501B00"/><circle cx="74" cy="54" r="5" fill="#501B00"/><path d="M44 70C49 78 71 78 76 70" stroke="#501B00" stroke-width="5" stroke-linecap="round"/><circle cx="38" cy="66" r="5" fill="#F59638" fill-opacity="0.45"/><circle cx="82" cy="66" r="5" fill="#F59638" fill-opacity="0.45"/><rect x="34" y="10" width="52" height="24" rx="12" fill="#EF8826"/><text x="60" y="27" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-weight="800" font-size="14">HEY!</text></svg>`,
  },
  {
    id: 'thumbs',
    label: 'Nice!',
    bg: '#FCE6CE',
    accent: '#EF8826',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="14" width="100" height="92" rx="34" fill="#FCEBD8"/><path d="M46 58V92H80C86 92 91 87 92 81L95 63C96 56 90 50 83 50H67L71 34C72 28 67 23 61 23C58 23 55 25 54 28L46 50V58Z" fill="#EF8826" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><rect x="26" y="52" width="20" height="40" rx="8" fill="#FFFFFF" stroke="#501B00" stroke-width="5"/><path d="M22 28L30 34M96 28L88 34M60 10V18" stroke="#F59638" stroke-width="4.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'heart',
    label: 'Love',
    bg: '#FDEEEE',
    accent: '#EB522A',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FDEEEE"/><path d="M60 94C60 94 22 71 22 44C22 30 33 21 45 21C52 21 57 25 60 30C63 25 68 21 75 21C87 21 98 30 98 44C98 71 60 94 60 94Z" fill="#EB522A" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><circle cx="43" cy="40" r="5" fill="#FFFFFF" fill-opacity="0.7"/><circle cx="94" cy="24" r="5" fill="#F59638"/><circle cx="24" cy="84" r="4" fill="#F59638"/></svg>`,
  },
  {
    id: 'coffee',
    label: 'Chai time',
    bg: '#FCEBD8',
    accent: '#501B00',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FCEBD8"/><path d="M44 26C44 20 50 18 50 12M60 28C60 22 66 20 66 14M76 26C76 20 82 18 82 12" stroke="#EF8826" stroke-width="4.5" stroke-linecap="round"/><path d="M28 42H84V72C84 85 73 94 56 94C39 94 28 85 28 72V42Z" fill="#FFFFFF" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><path d="M84 48H92C99 48 103 53 103 60C103 67 99 72 92 72H84" stroke="#501B00" stroke-width="5" stroke-linecap="round"/><rect x="24" y="94" width="68" height="8" rx="4" fill="#501B00"/><circle cx="48" cy="64" r="3.5" fill="#501B00"/><circle cx="64" cy="64" r="3.5" fill="#501B00"/><path d="M51 73C54 77 58 77 61 73" stroke="#501B00" stroke-width="3.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'laugh',
    label: 'Haha',
    bg: '#FCEBD8',
    accent: '#EF8826',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="46" fill="#FBDAB7" stroke="#501B00" stroke-width="5"/><path d="M36 48L48 54L36 60" stroke="#501B00" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M84 48L72 54L84 60" stroke="#501B00" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M36 69H84C82 86 72 94 60 94C48 94 38 86 36 69Z" fill="#501B00"/><path d="M46 84C51 79 69 79 74 84C70 90 65 93 60 93C55 93 50 90 46 84Z" fill="#EB522A"/><path d="M22 60C16 66 16 74 23 76C28 77 30 70 28 63L22 60Z" fill="#3BA4F5"/><path d="M98 60C104 66 104 74 97 76C92 77 90 70 92 63L98 60Z" fill="#3BA4F5"/></svg>`,
  },
  {
    id: 'fire',
    label: 'Fire!',
    bg: '#FCE6CE',
    accent: '#EB522A',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FCE6CE"/><path d="M62 14C65 30 82 36 86 58C90 80 77 100 58 100C38 100 26 83 30 62C33 46 44 42 46 30C52 38 56 42 56 48C62 38 60 24 62 14Z" fill="#EF8826" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><path d="M60 54C68 62 72 72 69 83C66 91 58 94 52 90C44 85 45 72 52 66C55 63 58 58 60 54Z" fill="#FFE082"/></svg>`,
  },
  {
    id: 'cool',
    label: 'Cool',
    bg: '#FCEBD8',
    accent: '#501B00',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="46" fill="#FFE0B5" stroke="#501B00" stroke-width="5"/><rect x="26" y="42" width="30" height="20" rx="8" fill="#501B00"/><rect x="64" y="42" width="30" height="20" rx="8" fill="#501B00"/><path d="M56 49H64M18 46H26M94 46H102" stroke="#501B00" stroke-width="5" stroke-linecap="round"/><path d="M34 48L44 48" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-opacity="0.7"/><path d="M72 48L82 48" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-opacity="0.7"/><path d="M44 76C52 84 68 84 76 76" stroke="#501B00" stroke-width="5" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'ok',
    label: 'OK!',
    bg: '#E8F7EE',
    accent: '#24B452',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="46" fill="#24B452" stroke="#501B00" stroke-width="5"/><path d="M38 62L53 77L84 44" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><rect x="34" y="88" width="52" height="22" rx="11" fill="#501B00"/><text x="60" y="103" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-weight="800" font-size="12">GOT IT</text></svg>`,
  },
  {
    id: 'party',
    label: 'Party',
    bg: '#FCEBD8',
    accent: '#EF8826',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FCEBD8"/><path d="M26 92L46 34L84 72L26 92Z" fill="#EF8826" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><path d="M39 56L62 79" stroke="#FFFFFF" stroke-width="5"/><path d="M68 24C74 28 70 38 78 40M84 36C90 30 98 36 100 28M56 18L60 28M96 58L86 60" stroke="#EB522A" stroke-width="4.5" stroke-linecap="round"/><circle cx="88" cy="22" r="4.5" fill="#24B452"/><circle cx="96" cy="48" r="4" fill="#501B00"/><circle cx="64" cy="36" r="4" fill="#24B452"/></svg>`,
  },
  {
    id: 'star',
    label: 'Super',
    bg: '#FFF3D1',
    accent: '#F59638',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FFF3D1"/><path d="M60 16L72 44L102 47L79 67L86 96L60 80L34 96L41 67L18 47L48 44L60 16Z" fill="#F59638" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><circle cx="51" cy="59" r="4" fill="#501B00"/><circle cx="69" cy="59" r="4" fill="#501B00"/><path d="M53 70C57 74 63 74 67 70" stroke="#501B00" stroke-width="4" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'clap',
    label: 'Bravo',
    bg: '#FCEBD8',
    accent: '#EF8826',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#FCEBD8"/><path d="M36 74L26 52C24 47 28 43 32 45L42 54L38 36C37 31 43 29 46 34L54 50L54 32C54 27 61 27 62 32L66 56L72 42C75 37 82 40 80 46L70 76C66 88 55 95 44 92C36 89 35 81 36 74Z" fill="#FFFFFF" stroke="#501B00" stroke-width="5" stroke-linejoin="round"/><path d="M84 22L88 32M96 34L88 40M70 18L68 26" stroke="#EF8826" stroke-width="4.5" stroke-linecap="round"/></svg>`,
  },
  {
    id: 'sleep',
    label: 'Goodnight',
    bg: '#EFE7DE',
    accent: '#501B00',
    svg: `<svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" fill="#EFE7DE"/><path d="M74 26C54 28 38 45 38 66C38 82 49 95 66 98C44 99 24 81 24 58C24 35 44 17 67 20C70 21 72 23 74 26Z" fill="#501B00"/><text x="64" y="48" fill="#EF8826" font-family="system-ui,sans-serif" font-weight="900" font-size="22">Z</text><text x="78" y="34" fill="#EF8826" font-family="system-ui,sans-serif" font-weight="900" font-size="16">z</text><circle cx="84" cy="70" r="4" fill="#F59638"/></svg>`,
  },
];

export function getStickerById(id: string): StickerDef | undefined {
  return TEXTIFY_STICKERS.find((s) => s.id === id);
}
