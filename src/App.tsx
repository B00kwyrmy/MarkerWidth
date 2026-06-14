import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { PluginManager } from 'sn-plugin-lib';
import { MARKER_SIZES, getMarkerSize, setMarkerSize, clearMarkerSize } from '../index';

// ─── Marker size picker ────────────────────────────────────────────────────────
//
// Pick a size and write markers normally. This plugin does NOT change the strokes
// on the device — it records each marker's chosen size, and ExportColorPDF renders
// the marker at that size in the PDF/PNG. So nothing is dropped, nothing shifts,
// and your colours are never disturbed. The marker looks native-width on the
// (grayscale) screen; the size shows up in the export. The size is STICKY — it
// stays in effect until you pick a different size or "Native size".

export default function App(): React.JSX.Element {
  const [selected, setSelected] = React.useState<number | null>(() => getMarkerSize());
  const [status, setStatus]     = React.useState('');

  const pickSize = (thickness: number, label: string) => {
    setMarkerSize(thickness);
    setSelected(thickness);
    setStatus(`Marker size ${label} set. Write your markers — the size appears when you export.`);
  };

  const pickNative = () => {
    clearMarkerSize();
    setSelected(null);
    setStatus('Back to native marker size. New markers export at full width.');
  };

  const onClose = () => {
    if (selected != null) setMarkerSize(selected);   // re-commit the shown selection
    PluginManager.closePluginView();
  };

  const renderSize = ({ label, thickness }: { label: string; thickness: number }) => {
    const sel = selected === thickness;
    return (
      <TouchableOpacity key={label}
        style={[styles.row, sel && styles.rowSelected]}
        onPress={() => pickSize(thickness, label)} activeOpacity={0.7}>
        <View style={styles.previewBox}>
          <View style={[styles.previewBar, { height: Math.max(3, parseFloat(label) * 6) }]} />
        </View>
        <Text style={styles.label} numberOfLines={1}>{label}</Text>
        {sel && <Text style={styles.check}>✓</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Marker Size</Text>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
          <Text style={styles.closeBtnText}>Close</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          Pick a size, then write your markers normally. The size is recorded and shows up
          when you export with Export Color PDF — the marker stays full-width on the device
          screen. The size stays in effect until you pick a different one or Native size.
        </Text>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {MARKER_SIZES.map(renderSize)}
        <TouchableOpacity
          style={[styles.row, selected === null && styles.rowSelected]}
          onPress={pickNative} activeOpacity={0.7}>
          <View style={styles.previewBox}>
            <View style={[styles.previewBar, styles.previewBarNative]} />
          </View>
          <Text style={styles.label} numberOfLines={1}>Native size</Text>
          {selected === null && <Text style={styles.check}>✓</Text>}
        </TouchableOpacity>
      </ScrollView>

      {status !== '' && (
        <View style={styles.statusBar}>
          <Text style={styles.statusText}>{status}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root:         { flex: 1, backgroundColor: '#FFFFFF' },
  header:       { flexDirection:'row', alignItems:'center', justifyContent:'space-between', paddingHorizontal:20, paddingVertical:14, borderBottomWidth:1, borderBottomColor:'#000000' },
  headerTitle:  { fontSize:18, fontWeight:'bold', color:'#000000' },
  closeBtn:     { borderWidth:1, borderColor:'#000000', paddingHorizontal:16, paddingVertical:8 },
  closeBtnText: { fontSize:14, color:'#000000' },
  banner:       { backgroundColor:'#F4F4F4', paddingHorizontal:20, paddingVertical:10, borderBottomWidth:1, borderBottomColor:'#DDDDDD' },
  bannerText:   { fontSize:12, color:'#333333', lineHeight:18 },
  list:         { flex:1 },
  listContent:  { paddingVertical:8 },
  row:          { flexDirection:'row', alignItems:'center', paddingHorizontal:16, paddingVertical:16, borderBottomWidth:1, borderBottomColor:'#EEEEEE' },
  rowSelected:  { backgroundColor:'#F0F0F0' },
  previewBox:   { width:80, height:40, justifyContent:'center', marginRight:18 },
  previewBar:   { backgroundColor:'#000000', borderRadius:2 },
  previewBarNative:{ height:36 },
  label:        { flex:1, fontSize:20, fontWeight:'600', color:'#000000' },
  check:        { fontSize:26, fontWeight:'bold', color:'#000000' },
  statusBar:    { paddingHorizontal:20, paddingVertical:10, borderTopWidth:1, borderTopColor:'#CCCCCC', backgroundColor:'#F8F8F8' },
  statusText:   { fontSize:12, color:'#333333' },
});
