import React from 'react';
import { StyleSheet, View } from 'react-native';
import { palette } from '../lib/theme';

export default function SectionCard({ children }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 20,
    gap: 12
  }
});
