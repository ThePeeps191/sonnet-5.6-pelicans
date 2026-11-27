// Times of day. Every system (sky bake, lights, sea, haze, grading) reads from
// one of these. Colours are authored in sRGB; sun/moon discs are linear HDR.

export const PRESETS = {
  golden: {
    label: 'Golden Hour',
    sunElevation: 8.5, sunAzimuth: -151,
    sunColor: '#ffb066', sunIntensity: 4.3, sunDisk: [38, 21, 8], discRadius: 0.0165, moon: 0,
    sky: {
      zenith: '#1b416f', mid: '#5f86ae', horizonSun: '#f9a24a', horizonAnti: '#bd8795',
      glow: '#ff7a26', glowStrength: 0.62,
      cloudLit: '#ffbd84', cloudLitGain: 1.75, cloudShade: '#655774', cloudTop: '#a9a0b8',
      cirrus: '#ffbf98', cirrusAmount: 0.8, coverage: 0.55, seaBounce: '#6e5650', offset: [3.1, 0, 7.4],
    },
    sea: { deep: '#0b3342', scatter: '#1a8274', foam: '#ffe9d4', glitter: 1.0 },
    haze: 0.00098,
    hemi: { sky: '#9db9e0', ground: '#b98660', intensity: 0.7 },
    fill: { color: '#ffd0a6', intensity: 1.35 },
    rim: '#ff9a45', skyRim: '#6a90c4', rimPower: 1.0,
    envIntensity: 0.95, exposure: 0.8, bloom: 0.22, rays: 0.42,
    stars: 0, aurora: 0, lamp: 0.55, beam: 0.12,
    grade: { shadows: '#10203a', highlights: '#fff0da', saturation: 1.07, contrast: 1.04 },
  },

  dawn: {
    label: 'Rose Dawn',
    sunElevation: 3.2, sunAzimuth: -149,
    sunColor: '#ff9672', sunIntensity: 3.4, sunDisk: [22, 9.5, 6], discRadius: 0.019, moon: 0,
    sky: {
      zenith: '#243366', mid: '#7476ac', horizonSun: '#ff8f68', horizonAnti: '#a58ab8',
      glow: '#ff5f4e', glowStrength: 0.95,
      cloudLit: '#ff9c92', cloudLitGain: 1.6, cloudShade: '#443d68', cloudTop: '#8d82b4',
      cirrus: '#ffa8b0', cirrusAmount: 1.0, coverage: 0.55, seaBounce: '#3a3048', offset: [11.7, 0, 2.2],
    },
    sea: { deep: '#0b1731', scatter: '#2b5c76', foam: '#ffdfe0', glitter: 0.85 },
    haze: 0.0015,
    hemi: { sky: '#a9a8e0', ground: '#8a5e6c', intensity: 0.75 },
    fill: { color: '#ffc3c0', intensity: 1.1 },
    rim: '#ff8668', skyRim: '#8a86d0', rimPower: 1.05,
    envIntensity: 1.05, exposure: 0.92, bloom: 0.28, rays: 0.4,
    stars: 0.12, aurora: 0, lamp: 0.9, beam: 0.5,
    grade: { shadows: '#1c1840', highlights: '#fff0ec', saturation: 1.05, contrast: 1.03 },
  },

  noon: {
    label: 'Azure Noon',
    sunElevation: 46, sunAzimuth: -192,
    sunColor: '#fff1dc', sunIntensity: 3.3, sunDisk: [34, 31, 26], discRadius: 0.012, moon: 0,
    sky: {
      zenith: '#0f4f9e', mid: '#4b92d6', horizonSun: '#c4e3f4', horizonAnti: '#a6cdea',
      glow: '#fff1cf', glowStrength: 0.28,
      cloudLit: '#fff8ee', cloudLitGain: 1.25, cloudShade: '#8097b8', cloudTop: '#dde8f6',
      cirrus: '#ffffff', cirrusAmount: 0.55, coverage: 0.46, seaBounce: '#2f5666', offset: [1.4, 0, 14.9],
    },
    sea: { deep: '#032b4c', scatter: '#0c8f94', foam: '#f2fbff', glitter: 0.6 },
    haze: 0.00085,
    hemi: { sky: '#b9d8ff', ground: '#7fa3ab', intensity: 0.75 },
    fill: { color: '#e6f1ff', intensity: 0.6 },
    rim: '#fff0d0', skyRim: '#8fbcf0', rimPower: 0.55,
    envIntensity: 1.0, exposure: 0.84, bloom: 0.14, rays: 0.12,
    stars: 0, aurora: 0, lamp: 0.0, beam: 0.0,
    grade: { shadows: '#0e2440', highlights: '#fdfbf4', saturation: 1.08, contrast: 1.05 },
  },

  moon: {
    label: 'Moonlight',
    sunElevation: 7.0, sunAzimuth: -150,
    sunColor: '#a8c3ff', sunIntensity: 1.6, sunDisk: [1.02, 1.12, 1.3], discRadius: 0.03, moon: 1,
    sky: {
      zenith: '#020616', mid: '#09183a', horizonSun: '#25447a', horizonAnti: '#101c3d',
      glow: '#5c7fc4', glowStrength: 0.26,
      cloudLit: '#6580bc', cloudLitGain: 0.9, cloudShade: '#0a1128', cloudTop: '#1d2c55',
      cirrus: '#5a74b0', cirrusAmount: 0.4, coverage: 0.42, seaBounce: '#06101f', offset: [7.9, 0, 11.3],
    },
    sea: { deep: '#06284a', scatter: '#11506e', foam: '#b9d2ff', glitter: 1.15 },
    haze: 0.0012,
    hemi: { sky: '#5d7dc8', ground: '#14223c', intensity: 0.8 },
    fill: { color: '#9db4ec', intensity: 1.05 },
    rim: '#8db2ff', skyRim: '#3dd6b0', rimPower: 0.9, rimFloor: 0.05,
    envIntensity: 1.35, exposure: 1.18, bloom: 0.4, rays: 0.14,
    stars: 1, aurora: 1, lamp: 2.6, beam: 1.0,
    grade: { shadows: '#061a30', highlights: '#e9f1ff', saturation: 1.02, contrast: 1.05 },
  },
};
