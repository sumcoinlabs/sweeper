import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {
  SWEEP_MODES,
  modeSwitcherCaption,
  type SweepMode,
} from '../services/sweepFlow';
import {palette} from './ui';

/**
 * Compact segmented control shown inside an active sweep so the user can move
 * between the Guided Room Sweep and the Quick Camera Check without backing
 * out to a menu.
 */
export function SweepModeSwitcher({
  mode,
  onChange,
  showCaption = false,
}: {
  mode: SweepMode;
  onChange: (mode: SweepMode) => void;
  showCaption?: boolean;
}) {
  return (
    <View style={styles.container}>
      <View accessibilityRole="tablist" style={styles.track}>
        {SWEEP_MODES.map(option => {
          const selected = option.id === mode;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="tab"
              accessibilityLabel={option.id === 'guided' ? 'Guided Room Sweep mode' : 'Quick Camera Check mode'}
              accessibilityHint={option.hint}
              accessibilityState={{selected}}
              onPress={() => onChange(option.id)}
              style={[styles.tab, selected && styles.tabSelected]}>
              <Text
                numberOfLines={1}
                style={[styles.tabText, selected && styles.tabTextSelected]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {showCaption ? (
        <Text style={styles.caption}>{modeSwitcherCaption(mode)}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 4,
  },
  track: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
  },
  tab: {
    flex: 1,
    minHeight: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tabSelected: {
    backgroundColor: palette.accent,
  },
  tabText: {
    color: palette.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  tabTextSelected: {
    color: palette.onAccent,
    fontWeight: '800',
  },
  caption: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
    textAlign: 'center',
  },
});
