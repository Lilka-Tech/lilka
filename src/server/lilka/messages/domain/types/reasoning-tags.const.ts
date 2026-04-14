export const REASONING_OPEN_TAG = '<think>';
export const REASONING_CLOSE_TAG = '</think>';

export const REASONING_TAG_REGEX = new RegExp(
  `${REASONING_OPEN_TAG}[\\s\\S]*?${REASONING_CLOSE_TAG}`,
  'g',
);
