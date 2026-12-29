// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import React, {useEffect, useRef, useState} from 'react';
import {Linking, StyleSheet, Text, View} from 'react-native';
import {NetworkInfo} from 'react-native-network-info';
import {Body, Card, SecondaryButton} from './ui';
import {
  buildOnvifCard,
  fetchOnvifDeviceInfo,
  isPrivateLanIpv4,
  sameLanSubnet24,
  type OnvifDeviceInfo,
} from '../services/onvifScanner';
import type {NetworkDevice} from '../types';

/** At most this many devices get the optional device-information request. */
const MAX_INFO_LOOKUPS = 6;

function confirmedRtspPort(device: NetworkDevice): number | null {
  const hit = device.fingerprints?.find(
    fingerprint => fingerprint.protocol === 'rtsp' && fingerprint.confirmed,
  );
  return hit ? hit.port : null;
}

function httpPort(device: NetworkDevice): number | null {
  const hit = device.fingerprints?.find(
    fingerprint => fingerprint.protocol === 'http',
  );
  return hit ? hit.port : null;
}

/**
 * Plain-language cards for devices that answered ONVIF WS-Discovery or
 * confirmed an RTSP video stream (e.g. port 554).
 */
export type OnvifResultsProps = { devices: NetworkDevice[] };

export function OnvifResults({devices}: OnvifResultsProps) {
  const cameraDevices = devices.filter(
    device => device.onvif || confirmedRtspPort(device) != null,
  );
  const [localIPv4, setLocalIPv4] = useState<string | null>(null);
  const [infos, setInfos] = useState<Record<string, OnvifDeviceInfo>>({});
  const requestedRef = useRef(new Set<string>());
  const ipKey = cameraDevices.map(device => device.ip).join(',');

  useEffect(() => {
    let live = true;
    if (cameraDevices.length === 0) return;
    NetworkInfo.getIPV4Address()
      .then(value => {
        if (live) setLocalIPv4(typeof value === 'string' ? value.trim() : null);
      })
      .catch(() => {
        if (live) setLocalIPv4(null);
      });
    return () => {
      live = false;
    };
  }, [cameraDevices.length]);

  // Optional, bounded GetDeviceInformation: same-/24 private devices only,
  // one at a time, each with a short timeout and no credentials.
  useEffect(() => {
    if (!localIPv4 || !isPrivateLanIpv4(localIPv4)) return;
    let live = true;
    const targets = cameraDevices
      .filter(
        device =>
          !requestedRef.current.has(device.ip) &&
          isPrivateLanIpv4(device.ip) &&
          sameLanSubnet24(device.ip, localIPv4),
      )
      .slice(0, Math.max(0, MAX_INFO_LOOKUPS - requestedRef.current.size));

    (async () => {
      for (const device of targets) {
        requestedRef.current.add(device.ip);
        const known = device.onvif?.details?.port;
        const ports = Array.from(
          new Set([...(known ? [known] : []), 80, 8000, 8080, 8899, 554]),
        );
        const info = await fetchOnvifDeviceInfo(device.ip, {ports});
        if (!live) return;
        if (info) {
          console.log(
            `[SWEEPER][WIFI][DEVICE_INFO] ip=${device.ip} port=${info.port} manufacturer=${info.manufacturer || 'unknown'} model=${info.model || 'unknown'}`,
          );
          setInfos(current => ({...current, [device.ip]: info}));
        }
      }
    })().catch(() => {});

    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ipKey, localIPv4]);

  if (cameraDevices.length === 0) return null;

  return (
    <>
      {cameraDevices.map((device, index) => {
        const rtspPort = confirmedRtspPort(device);
        const card = buildOnvifCard({
          ip: device.ip,
          videoDevice: Boolean(device.onvif?.videoDevice),
          details: device.onvif?.details,
          localIPv4,
          rtsp: rtspPort != null ? {port: rtspPort} : null,
          httpPort: httpPort(device),
          deviceInfo: infos[device.ip] ?? null,
        });
        const url = card.browserUrl;

        return (
          <Card key={`camera-${device.ip}-${index}`} style={styles.card}>
            <Text style={styles.label}>{card.label}</Text>
            <Text style={styles.title}>{card.title}</Text>

            <View style={styles.row}>
              <Text style={styles.key}>Name / model</Text>
              <Text style={styles.value}>{card.nameModel}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.key}>Manufacturer</Text>
              <Text style={styles.value}>{card.manufacturer}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.key}>IP address</Text>
              <Text style={styles.value}>{card.ip}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.key}>Port</Text>
              <Text style={styles.value}>{card.port}</Text>
            </View>
            {card.streamPort !== 'Unknown' && card.streamPort !== card.port ? (
              <View style={styles.row}>
                <Text style={styles.key}>Video stream port</Text>
                <Text style={styles.value}>{card.streamPort}</Text>
              </View>
            ) : null}
            {card.firmware !== 'Unknown' ? (
              <View style={styles.row}>
                <Text style={styles.key}>Firmware</Text>
                <Text style={styles.value}>{card.firmware}</Text>
              </View>
            ) : null}
            {card.location !== 'Unknown' ? (
              <View style={styles.row}>
                <Text style={styles.key}>Location</Text>
                <Text style={styles.value}>{card.location}</Text>
              </View>
            ) : null}

            <Body>{card.summary}</Body>

            {url ? (
              <SecondaryButton
                title="OPEN IN BROWSER"
                onPress={() => {
                  Linking.openURL(url).catch(error => {
                    console.warn(
                      `[SWEEPER][WIFI][CAMERA_CARD] could not open browser: ${
                        error instanceof Error ? error.message : String(error)
                      }`,
                    );
                  });
                }}
              />
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  card: {marginTop: 12, gap: 8},
  label: {color: '#58D6C0', fontWeight: '800', letterSpacing: 1, fontSize: 12},
  title: {color: '#FFFFFF', fontWeight: '800', fontSize: 18},
  row: {flexDirection: 'row', justifyContent: 'space-between', gap: 12},
  key: {color: '#9FB0C3', fontWeight: '600'},
  value: {color: '#FFFFFF', flexShrink: 1, textAlign: 'right'},
});
