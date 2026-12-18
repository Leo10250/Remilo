// Web is a local visual-review surface only; the product remains Android-only.
module.exports = ({ config }) => {
  const baseConfig = {
    ...config,
    plugins: [...(config.plugins ?? []), 'expo-sharing'],
  };

  return process.env.REMILO_UI_PREVIEW === '1'
    ? {
        ...baseConfig,
        platforms: ['android', 'web'],
        web: {
          ...baseConfig.web,
          ...(process.env.REMILO_UI_PREVIEW_STATIC === '1' ? { output: 'single' } : {}),
        },
      }
    : baseConfig;
};
