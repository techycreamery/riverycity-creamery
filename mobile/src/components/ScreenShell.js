import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { palette } from '../lib/theme';

export default function ScreenShell({ children, includeTopInset = true }) {
  return (
    <SafeAreaView style={styles.safeArea} edges={includeTopInset ? ['top'] : []}>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: palette.page
  },
  content: {
    padding: 20,
    gap: 18,
    backgroundColor: palette.page,
    minHeight: '100%'
  }
});
