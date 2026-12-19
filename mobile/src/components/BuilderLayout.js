import React from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, shadow } from '../lib/theme';
import { currency } from '../lib/format';
import { Button, CloseButton } from './ui';

// A full-screen builder: title and picture up top, sections, and a footer with
// the running total and the add button.
export default function BuilderLayout({ title, image, onClose, total, addLabel, onAdd, addDisabled, note, children }) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <CloseButton onPress={onClose} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {image ? (
            <View style={styles.hero}>
              <Image source={image} style={styles.heroImage} resizeMode="cover" />
            </View>
          ) : null}
          {children}
        </ScrollView>
        <View style={[styles.foot, { paddingBottom: insets.bottom + 12 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.total}>{currency(total)}</Text>
            {note ? <Text style={styles.note}>{note}</Text> : null}
          </View>
          <Button title={addLabel} onPress={onAdd} disabled={addDisabled} style={{ minWidth: 170 }} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function BuilderSection({ title, hint, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {children}
    </View>
  );
}

export function ChoiceGrid({ children }) {
  return <View style={styles.grid}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 10 },
  title: { fontFamily: fonts.serif, fontSize: 26, color: colors.navy, flex: 1, marginRight: 12 },
  body: { paddingHorizontal: 16, paddingBottom: 24 },
  hero: { height: 280, borderRadius: radius.card, backgroundColor: colors.tile, overflow: 'hidden', marginBottom: 14 },
  heroImage: { width: '100%', height: '100%' },
  section: { backgroundColor: colors.white, borderRadius: radius.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)' },
  sectionTitle: { fontFamily: fonts.serifSemi, fontSize: 19, color: colors.navy, marginBottom: 4 },
  hint: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginBottom: 10, lineHeight: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line, ...shadow },
  totalLabel: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase', color: colors.steel },
  total: { fontFamily: fonts.serif, fontSize: 24, color: colors.navy },
  note: { fontFamily: fonts.sans, fontSize: 12, color: colors.errorText, marginTop: 2 }
});
