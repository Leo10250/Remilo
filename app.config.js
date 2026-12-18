// Web is a local visual-review surface only; the product remains Android-only.
module.exports = ({ config }) =>
  process.env.REMILO_UI_PREVIEW === '1'
    ? {
        ...config,
        platforms: ['android', 'web'],
        web: {
          ...config.web,
          ...(process.env.REMILO_UI_PREVIEW_STATIC === '1' ? { output: 'single' } : {}),
        },
      }
    : config;
