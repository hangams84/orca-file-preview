// Only what the PDF engine uses (pdf-lib 1.17.1, MIT).
export interface PDFPage {
  readonly __page: true
}
export declare class PDFDocument {
  static load(bytes: Uint8Array | ArrayBuffer, options?: { ignoreEncryption?: boolean; updateMetadata?: boolean; throwOnInvalidObject?: boolean }): Promise<PDFDocument>
  static create(options?: { updateMetadata?: boolean }): Promise<PDFDocument>
  getPageCount(): number
  copyPages(src: PDFDocument, indices: number[]): Promise<PDFPage[]>
  addPage(page: PDFPage): PDFPage
  setTitle(title: string): void
  setProducer(producer: string): void
  save(options?: { useObjectStreams?: boolean; addDefaultPage?: boolean }): Promise<Uint8Array>
}
