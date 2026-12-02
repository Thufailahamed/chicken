import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import { apiText } from './api';

/** Server renders HTML (invoice, statement); device converts to PDF and opens the share sheet. */
export async function sharePdfFromApi(path: string) {
  const html = await apiText(path);
  await sharePdf(html);
}

export async function sharePdf(html: string) {
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  else await Print.printAsync({ uri });
}

export async function shareCsv(path: string, title: string) {
  const csv = await apiText(path);
  await Share.share({ title, message: csv });
}
