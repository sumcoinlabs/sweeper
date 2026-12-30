import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  SafeAreaView,
  StyleSheet,
} from 'react-native';
import { useWindowDimensions } from 'react-native';

const CREAM = '#F6F4EF';
const WHITE = '#FFFFFF';
const GREEN = '#0F7A4A';
const TEXT_PRIMARY = '#1A1A1A';
const TEXT_SECONDARY = '#666666';
const MIN_TOUCH_TARGET = 44;

interface Device {
  id: string;
  name: string;
  confidence: 'Low' | 'Medium' | 'High';
  photos: { uri: string; exif?: Record<string, unknown>; gps?: { latitude: number; longitude: number } }[];
  checklist: string[];
  lat: number;
  lng: number;
}

const MOCK_DEVICES: Device[] = [
  {
    id: '1',
    name: 'Living Room Camera',
    confidence: 'High',
    photos: [
      { uri: 'https://via.placeholder.com/300', exif: { Make: 'Apple', Model: 'iPhone 14' }, gps: { latitude: 37.7749, longitude: -122.4194 } },
    ],
    checklist: ['Check lens', 'Verify power'],
    lat: 0.3,
    lng: 0.4,
  },
  {
    id: '2',
    name: 'Front Door Sensor',
    confidence: 'Medium',
    photos: [],
    checklist: ['Test battery', 'Check signal'],
    lat: 0.6,
    lng: 0.2,
  },
];

const ConfidenceBadge = ({ level }: { level: string }) => {
  const bg = level === 'High' ? GREEN : level === 'Medium' ? '#D4A017' : '#999999';
  return (
    <View
      style={[styles.badge, { backgroundColor: bg }]}
      accessibilityRole="status"
      accessibilityLabel={`${level} confidence level`}
    >
      <Text style={styles.badgeText}>{level} confidence</Text>
    </View>
  );
};

const MapPin = ({ device, onPress }: { device: Device; onPress: () => void }) => (
  <TouchableOpacity
    style={[styles.pin, { left: `${device.lng * 80}%`, top: `${device.lat * 80}%` }]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={`Map pin for ${device.name}`}
    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
  >
    <View style={styles.pinInner} />
  </TouchableOpacity>
);

const PhotoItem = ({ uri, index }: { uri: string; index: number }) => {
  const dimensions = useWindowDimensions();
  const columns = dimensions.width >= 768 ? 3 : 2;
  const photoWidth = (dimensions.width - 48) / columns;
  const photoSize = Math.min(Math.max(photoWidth, 80), 200);

  return (
    <Image
      source={{ uri }}
      style={[styles.photo, { width: photoSize, height: photoSize }]}
      resizeMode="cover"
      accessibilityRole="image"
      accessibilityLabel={`Evidence photo ${index + 1}`}
    />
  );
};

const DeviceDetail = ({ device, onClose }: { device: Device; onClose: () => void }) => {
  const dimensions = useWindowDimensions();
  const isTablet = dimensions.width >= 768;

  return (
    <View
      style={[styles.detailSheet, isTablet && styles.detailSheetTablet]}
      accessibilityRole="dialog"
      accessibilityLabel={`Device details for ${device.name}`}
      accessibilityHint="Shows device information, photos, and checklist items"
    >
      <View style={styles.detailHeader}>
        <Text style={styles.detailTitle}>{device.name}</Text>
        <ConfidenceBadge level={device.confidence} />
      </View>

      <Text style={styles.disclaimerText}>
        This property has not been verified as clean or safe.
      </Text>

      <ScrollView style={styles.detailContent}>
        {device.photos.length > 0 && (
          <View style={styles.photoGrid}>
            {device.photos.map((photo, i) => (
              <PhotoItem key={`${photo.uri}-${i}`} uri={photo.uri} index={i} />
            ))}
          </View>
        )}
        <Text style={styles.sectionTitle}>Checklist</Text>
        {device.checklist.map((item, i) => (
          <View key={i} style={styles.checklistItem}>
            <View style={styles.checkIcon} />
            <Text style={styles.checkText}>{item}</Text>
          </View>
        ))}
      </ScrollView>
      <TouchableOpacity
        style={[styles.primaryButton, { backgroundColor: GREEN }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Continue to next step"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Text style={styles.primaryButtonText}>Continue</Text>
      </TouchableOpacity>
    </View>
  );
};

export default function MapScreen() {
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.mapArea}
        contentContainerStyle={styles.mapContent}
        accessibilityRole="map"
        accessibilityLabel="Property map showing device locations"
      >
        <Text style={styles.mapTitle}>Property map</Text>
        {MOCK_DEVICES.map((device) => (
          <MapPin
            key={device.id}
            device={device}
            onPress={() => setSelectedDevice(device)}
          />
        ))}
      </ScrollView>
      {selectedDevice && (
        <DeviceDetail
          device={selectedDevice}
          onClose={() => setSelectedDevice(null)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: CREAM,
  },
  mapArea: {
    flex: 1,
  },
  mapContent: {
    position: 'relative',
    height: '70%',
    backgroundColor: '#E8E5DF',
  },
  mapTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: TEXT_PRIMARY,
    margin: 16,
  },
  pin: {
    position: 'absolute',
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
  pinInner: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: WHITE,
  },
  detailSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: WHITE,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    maxHeight: '60%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 8,
  },
  detailSheetTablet: {
    left: '10%',
    right: '10%',
    maxHeight: '50%',
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  detailTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: TEXT_PRIMARY,
    flex: 1,
    marginRight: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    minHeight: MIN_TOUCH_TARGET * 0.5,
    minWidth: MIN_TOUCH_TARGET * 0.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    color: WHITE,
    fontSize: 13,
    fontWeight: '600',
  },
  disclaimerText: {
    fontSize: 14,
    color: TEXT_SECONDARY,
    fontStyle: 'italic',
    marginBottom: 12,
    lineHeight: 20,
  },
  detailContent: {
    marginBottom: 16,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
  },
  photo: {
    borderRadius: 8,
    marginRight: 8,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: TEXT_PRIMARY,
    marginBottom: 8,
  },
  checklistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    marginBottom: 4,
    paddingVertical: 4,
  },
  checkIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GREEN,
    marginRight: 10,
    flexShrink: 0,
  },
  checkText: {
    fontSize: 16,
    color: TEXT_SECONDARY,
    flex: 1,
  },
  primaryButton: {
    height: MIN_TOUCH_TARGET + 4,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
  },
  primaryButtonText: {
    color: WHITE,
    fontSize: 16,
    fontWeight: '600',
  },
});
