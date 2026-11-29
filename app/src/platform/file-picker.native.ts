export async function pickFiles(
  _accept: string,
  _multiple = false,
): Promise<File[]> {
  throw new Error('Native file picking not implemented');
}
