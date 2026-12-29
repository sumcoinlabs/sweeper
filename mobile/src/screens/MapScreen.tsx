import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  useWindowDimensions,
} from 'react-native';

const COLORS = {
  accent: '#2563eb',
  background: '#ffffff',
  surface: '#f8fafc',
  text: '#0f172a',
  textSecondary: '#475569',
  border: '#e2e8f0',
};

interface ReportPin {
  id: string;
  deviceId: string;
  deviceName: string;
  confidence: 'high' | 'medium' | 'low';
  photos: number;
  checklistItems: string[];
  x: number;
  y: number;
}

const MOCK_REPORTS: ReportPin[] = [
  {
    id: '1',
    deviceId: 'DEV-001',
    deviceName: 'Front Door Camera',
    confidence: 'high',
    photos: 3,
    checklistItems: ['Check lens', 'Verify power', 'Test motion'],
    x: 30,
    y: 20,
  },
  {
    id: '2',
    deviceId: 'DEV-002',
    deviceName: 'Backyard Sensor',
    confidence: 'medium',
    photos: 1,
    checklistItems: ['Battery level', 'Signal strength'],
    x: 70,
    y: 60,
  },
];

export default function MapScreen() {
  const [selectedPin, setSelectedPin] = useState<ReportPin | null>(null);
  const [hasReports] = useState(MOCK_REPORTS.length > 0);
  const { width: windowWidth } = useWindowDimensions();
  const mapHeight = Math.min(windowWidth * 0.6, 400);

  const confidenceColor = (confidence: string) => {
    switch (confidence) {
      case 'high':
        return '#16a34a';
      case 'medium':
        return '#d97706';
      case 'low':
        return '#dc2626';
      default:
        return '#6b7280';
    }
  };

  const handlePinPress = (pin: ReportPin) => {
    setSelectedPin(selectedPin?.id === pin.id ? null : pin);
  };

  if (!hasReports) {
    return (
      <View style={styles.container}>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No reports yet</Text>
          <Text style={styles.emptyText}>
            When reports come in, they will show up on the map.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView style={styles.mapContainer}>
        <View style={[styles.mapArea, { height: mapHeight }]}>
          {MOCK_REPORTS.map((pin) => (
            <Pressable
              key={pin.id}
              style={[
                styles.pin,
                { left: `${pin.x}%`, top: `${pin.y}%` },
                selectedPin?.id === pin.id && styles.pinSelected,
              ]}
              onPress={() => handlePinPress(pin)}
              accessible={true}
              accessibilityLabel={`Report for ${pin.deviceName}`}
              accessibilityRole="button"
            >
              <View
                style={[
                  styles.pinDot,
                  { backgroundColor: confidenceColor(pin.confidence) },
                ]}
              />
            </Pressable>
          ))}
        </View>

        {selectedPin && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{selectedPin.deviceName}</Text>
            <Text style={styles.cardSubtitle}>Device: {selectedPin.deviceId}</Text>
            <Text style={styles.cardConfidence}>
              Confidence: {selectedPin.confidence}
            </Text>
            <Text style={styles.cardPhotos}>Photos: {selectedPin.photos}</Text>
            <Text style={styles.cardChecklistTitle}>Checklist:</Text>
            {selectedPin.checklistItems.map((item, index) => (
              <Text key={index} style={styles.checklistItem}>
                • {item}
              </Text>
            ))}
            <Pressable
              style={styles.cardClose}
              onPress={() => setSelectedPin(null)}
              accessible={true}
              accessibilityLabel="Close report card"
              accessibilityRole="button"
            >
              <Text style={styles.cardCloseText}>Close</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  mapContainer: {
    flex: 1,
  },
  mapArea: {
    flex: 1,
    backgroundColor: COLORS.surface,
    position: 'relative',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    margin: 16,
  },
  pin: {
    position: 'absolute',
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pinSelected: {
    transform: [{ scale: 1.2 }],
  },
  pinDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  card: {
    backgroundColor: COLORS.surface,
    margin: 16,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  cardConfidence: {
    fontSize: 14,
    color: COLORS.accent,
    fontWeight: '500',
    marginBottom: 4,
  },
  cardPhotos: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  cardChecklistTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: COLORS.text,
    marginBottom: 8,
  },
  checklistItem: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  cardClose: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: COLORS.accent,
    borderRadius: 8,
    alignItems: 'center',
    minHeight: 44,
  },
  cardCloseText: {
    color: COLORS.background,
    fontSize: 16,
    fontWeight: '500',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
});
