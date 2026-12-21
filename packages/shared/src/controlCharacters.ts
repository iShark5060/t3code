export const withoutControlCharacters = (text: string) =>
  text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
