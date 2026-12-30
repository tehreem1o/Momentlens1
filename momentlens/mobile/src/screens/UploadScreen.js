import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useAuth } from '../AuthContext';
import { photoForm, request } from '../api';
import { Button, ErrorText, styles, colors } from '../ui';

// V1-07 / V2-02: Guest capture and venue-verified upload. Camera works anywhere.
// V1-08 / V2-03: Photographer upload from the library, no venue check.
// V2: each uploaded photo shows its AI processing status, with retry when processing failed.
const STATUS_TEXT = {
  pending: 'Waiting for processing',
  processing: 'Processing faces',
  ready: 'Ready',
  failed: 'Processing failed',
};

export default function UploadScreen({ route }) {
  const { eventId } = route.params;
  const { token } = useAuth();
  const [event, setEvent] = useState(null);
  const [subEventId, setSubEventId] = useState(null);
  const [queue, setQueue] = useState([]); // photos not yet sent: { key, photo, status, error }
  const [uploads, setUploads] = useState([]); // server-side status of photos this user uploaded
  const [proof, setProof] = useState(null); // { lat, lng } or { checkinCode }
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);
  const uploading = useRef(false);
  const scanLock = useRef(false);

  const isGuest = event?.myRole === 'guest';
  const anyInFlight = uploads.some((u) => u.processingStatus === 'pending' || u.processingStatus === 'processing');

  useEffect(() => {
    request(`/api/events/${eventId}`, { token })
      .then(setEvent)
      .catch((e) => setError(e.message));
  }, [eventId, token]);

  const loadUploads = useCallback(async () => {
    try {
      setUploads(await request(`/api/events/${eventId}/my-uploads`, { token }));
    } catch (e) {
      setError(e.message);
    }
  }, [eventId, token]);

  useFocusEffect(useCallback(() => { loadUploads(); }, [loadUploads]));

  // While anything is still processing, refresh the statuses every 3 seconds.
  useEffect(() => {
    if (!anyInFlight) return undefined;
    const timer = setInterval(loadUploads, 3000);
    return () => clearInterval(timer);
  }, [anyInFlight, loadUploads]);

  const enqueue = (photo) =>
    setQueue((q) => [...q, { key: `${Date.now()}-${Math.random()}`, photo, status: 'pending', error: '' }]);

  const setItem = (key, patch) =>
    setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  // Guest verification: the server decides. Upload repeats the same proof.
  const verify = async (nextProof) => {
    try {
      await request(`/api/events/${eventId}/verify-venue`, { method: 'POST', token, body: nextProof });
      setProof(nextProof);
      setVerified(true);
      setError('');
    } catch (e) {
      setProof(null);
      setVerified(false);
      setError(e.message);
    }
  };

  const verifyWithGps = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      setError('Allow location access, or scan the venue QR code instead.');
      return;
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    verify({ lat: pos.coords.latitude, lng: pos.coords.longitude });
  };

  const takePhoto = async () => {
    const shot = await cameraRef.current?.takePictureAsync({ quality: 0.8 });
    if (shot?.uri) enqueue({ uri: shot.uri, name: 'capture.jpg', mimeType: 'image/jpeg' });
  };

  const pickFromLibrary = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (!result.canceled) {
      result.assets.forEach((a) => enqueue({ uri: a.uri, name: a.fileName || 'photo.jpg', mimeType: a.mimeType || 'image/jpeg' }));
    }
  };

  // Sends queued photos one at a time. A photo leaves the queue once the server accepts it.
  // Its AI processing status is then tracked in "Your uploads".
  const uploadAll = async () => {
    if (uploading.current) return;
    uploading.current = true;
    const pending = queue.filter((i) => i.status !== 'done');
    for (const item of pending) {
      setItem(item.key, { status: 'uploading', error: '' });
      try {
        const extra = isGuest ? proof || {} : {};
        await request(`/api/events/${eventId}/photos`, {
          method: 'POST',
          token,
          form: photoForm(item.photo, { subEventId, ...extra }),
        });
        setItem(item.key, { status: 'done' });
      } catch (e) {
        setItem(item.key, { status: 'failed', error: e.message });
      }
    }
    setQueue((q) => q.filter((i) => i.status !== 'done'));
    uploading.current = false;
    loadUploads();
  };

  const retry = async (upload) => {
    try {
      await request(`/api/photos/${upload.id}/retry`, { method: 'POST', token });
      loadUploads();
    } catch (e) {
      Alert.alert('Could not retry', e.message);
    }
  };

  const canUpload = queue.some((i) => i.status !== 'done') && (!isGuest || verified);

  if (!event) return <ScrollView contentContainerStyle={styles.container}><ErrorText>{error || 'Loading...'}</ErrorText></ScrollView>;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {event.subEvents.length > 0 && (
        <>
          <Text style={styles.h2}>Sub-event</Text>
          <View style={styles.row}>
            {[{ id: null, name: 'Main event' }, ...event.subEvents].map((s) => (
              <Pressable
                key={s.id || 'main'}
                onPress={() => setSubEventId(s.id)}
                style={[styles.chip, subEventId === s.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, subEventId === s.id && { color: '#FFFFFF' }]}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {isGuest && (
        <View style={styles.card}>
          <Text style={styles.h2}>Venue verification</Text>
          <Text style={styles.muted}>Required to upload. You can still take photos without it.</Text>
          <Text style={styles.text}>{verified ? 'Verified at the venue' : 'Not verified yet'}</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}><Button title="Verify with GPS" variant="secondary" onPress={verifyWithGps} /></View>
            <View style={{ flex: 1 }}><Button title="Scan venue QR" variant="secondary" onPress={() => {
              if (!permission?.granted) requestPermission();
              else setError('Point the camera at the venue QR code in the Camera section.');
            }} /></View>
          </View>
        </View>
      )}

      {isGuest && (
        <View style={styles.card}>
          <Text style={styles.h2}>Camera</Text>
          {!permission?.granted ? (
            <Button title="Allow camera" onPress={requestPermission} />
          ) : (
            <>
              <CameraView
                ref={cameraRef}
                style={{ height: 320, borderRadius: 10, overflow: 'hidden' }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  // Ignore repeated frames of the same code while a check is in flight.
                  if (!data || verified || scanLock.current) return;
                  scanLock.current = true;
                  verify({ checkinCode: data }).finally(() => { scanLock.current = false; });
                }}
              />
              <Button title="Take photo" onPress={takePhoto} />
            </>
          )}
        </View>
      )}

      {!isGuest && (
        <View style={styles.card}>
          <Text style={styles.h2}>Professional photos</Text>
          <Text style={styles.muted}>Choose photos from your library. No venue check is needed.</Text>
          <Button title="Choose photos" onPress={pickFromLibrary} />
        </View>
      )}

      {isGuest && <Button title="Choose from library" variant="secondary" onPress={pickFromLibrary} />}

      <View style={styles.card}>
        <Text style={styles.h2}>Upload queue ({queue.length})</Text>
        {queue.length === 0 && <Text style={styles.muted}>Nothing waiting to upload.</Text>}
        {queue.map((i) => (
          <Text key={i.key} style={styles.text}>
            {i.photo.name} · {i.status === 'failed' ? `Failed: ${i.error}` : i.status === 'uploading' ? 'Sending' : 'Waiting'}
          </Text>
        ))}
        <Button
          title={queue.some((i) => i.status === 'failed') ? 'Retry uploads' : 'Upload'}
          onPress={uploadAll}
          disabled={!canUpload}
        />
        {isGuest && !verified && <Text style={[styles.muted, { color: colors.danger }]}>Verify at the venue before uploading.</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Your uploads</Text>
        <Text style={styles.muted}>Faces are processed in the background. A photo is shown to Guests once it is ready.</Text>
        {uploads.length === 0 && <Text style={styles.muted}>No uploads yet.</Text>}
        {uploads.map((u) => (
          <View key={u.id} style={styles.row}>
            <Text style={[styles.text, { flex: 1 }]}>
              {STATUS_TEXT[u.processingStatus] || u.processingStatus}
              {u.processingStatus === 'failed' ? ` (${u.processingError || 'error'})` : ''}
            </Text>
            {u.processingStatus === 'failed' && <Button title="Retry" variant="secondary" onPress={() => retry(u)} />}
          </View>
        ))}
      </View>

      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
