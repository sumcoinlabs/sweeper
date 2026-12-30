import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  SafeAreaView,
  Dimensions,
  StyleSheet,
} from 'react-native';

const { height } = Dimensions.get('window');
const CREAM = '#F6F4EF';
const WHITE = '#FFFFFF';
const GREEN = '#0F7A4A';
const TEXT_PRIMARY = '#1A1A1A';
const TEXT_SECONDARY = '#666666';

interface Device {
  id: string;
  name: string;
  confidence: 'Low' | 'Medium' | 'High';
  photos: string[];
  checklist: string[];
  lat: number;
  lng: number;
}

const MOCK_DEVICES: Device[] = [
  {
    id: '1',
    name: 'Living Room Camera',
    confidence: 'High',
    photos: ['https://via.placeholder.com/150'],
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
    <View style={[styles.badge, { backgroundColor: bg }]}>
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
  >
    <View style={styles.pinInner} />
  </TouchableOpacity>
);

const DeviceDetail = ({ device, onClose }: { device: Device; onClose: () => void }) => (
  <View style={styles.detailSheet}>
    <View style={styles.detailHeader}>
      <Text style={styles.detailTitle}>{device.name}</Text>
      <ConfidenceBadge level={device.confidence} />
    </View>
    <ScrollView style={styles.detailContent}>
      {device.photos.length > 0 && (
        <View style={styles.photoGrid}>
          {device.photos.map((uri, i) => (
            <Image key={i} source={{ uri }} style={styles.photo} resizeMode="cover" />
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
      accessibilityLabel="Continue"
    >
      <Text style={styles.primaryButtonText}>Continue</Text>
    </TouchableOpacity>
  </View>
);

export default function MapScreen() {
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.mapArea} contentContainerStyle={styles.mapContent}>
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
    height: height * 0.7,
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
    width: 44,
    height: 44,
    borderRadius: 22,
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
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: WHITE,
    fontSize: 12,
    fontWeight: '600',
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
    width: 100,
    height: 100,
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
    marginBottom: 8,
  },
  checkIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GREEN,
    marginRight: 10,
  },
  checkText: {
    fontSize: 16,
    color: TEXT_SECONDARY,
  },
  primaryButton: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: WHITE,
    fontSize: 16,
    fontWeight: '600',
  },
});
