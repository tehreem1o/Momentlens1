import React, { useCallback, useState } from 'react';
import { Alert, Dimensions, Image, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../AuthContext';
import { imageSource, request } from '../api';
import { Button, ErrorText, styles, colors } from '../ui';

const COLUMNS = 3;
const THUMB = (Dimensions.get('window').width - 32 - (COLUMNS - 1) * 4) / COLUMNS;
const STATUS_TEXT = { pending: 'Pending', processing: 'Processing', ready: 'Ready', failed: 'Failed' };

// Rows of photos, grouped by sub-event.
function rowsOf(list) {
  const rows = [];
  for (let i = 0; i < list.length; i += COLUMNS) rows.push(list.slice(i, i + COLUMNS));
  return rows;
}

// V1-09 browsing, V2-04 blurred variants, V2-05 Find My Photos.
// Guests see only the variant they are allowed to see. Admin sees public (blurred) versions and manages Do Not Publish.
export default function AlbumScreen({ route }) {
  const { eventId } = route.params;
  const { token } = useAuth();
  const [event, setEvent] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [onlyMine, setOnlyMine] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isAdmin = event?.myRole === 'admin';
  const isGuest = event?.myRole === 'guest';

  const load = useCallback(async () => {
    try {
      const ev = await request(`/api/events/${eventId}`, { token });
      setEvent(ev);
      const query = onlyMine && ev.myRole === 'guest' ? '?matched=1' : '';
      setPhotos(await request(`/api/events/${eventId}/photos${query}`, { token }));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [eventId, token, onlyMine]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const findMyPhotos = async () => {
    try {
      const result = await request(`/api/events/${eventId}/find-my-photos`, { method: 'POST', token });
      setMessage(result.matchedPhotos ? `Found ${result.matchedPhotos} photo(s) with you in them.` : 'No photos matched your reference photos yet.');
      setOnlyMine(true);
    } catch (e) {
      Alert.alert('Find My Photos', e.message);
    }
  };

  const toggleDoNotPublish = async (photo) => {
    try {
      await request(`/api/photos/${photo.id}`, { method: 'PATCH', token, body: { doNotPublish: !photo.doNotPublish } });
      load();
    } catch (e) {
      Alert.alert('Could not update', e.message);
    }
  };

  const groups = event
    ? [{ id: null, name: 'Main event' }, ...event.subEvents].map((s) => ({
        title: s.name,
        photos: photos.filter((p) => p.subEventId === s.id),
      }))
    : [];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ErrorText>{error}</ErrorText>
      {event && (
        <Text style={styles.muted}>
          Album is {event.albumOpen ? 'open' : 'closed'}
          {isAdmin ? ' · Admin view: blurred copies, with Do Not Publish controls' : ''}
        </Text>
      )}

      {isGuest && (
        <View style={styles.card}>
          <Text style={styles.h2}>Find My Photos</Text>
          <Text style={styles.muted}>Uses your reference photos and only looks at photos from this event.</Text>
          <Button title="Find my photos" onPress={findMyPhotos} />
          <View style={styles.row}>
            <View style={{ flex: 1 }}><Button title="All photos" variant={onlyMine ? 'secondary' : 'primary'} onPress={() => setOnlyMine(false)} /></View>
            <View style={{ flex: 1 }}><Button title="Found for me" variant={onlyMine ? 'primary' : 'secondary'} onPress={() => setOnlyMine(true)} /></View>
          </View>
          {message ? <Text style={styles.muted}>{message}</Text> : null}
        </View>
      )}

      {groups.map((group) =>
        group.photos.length === 0 ? null : (
          <View key={group.title} style={styles.card}>
            <Text style={styles.h2}>{group.title}</Text>
            {rowsOf(group.photos).map((row, idx) => (
              <View key={idx} style={{ flexDirection: 'row', gap: 4 }}>
                {row.map((p) => (
                  <View key={p.id} style={{ width: THUMB }}>
                    {isAdmin && p.processingStatus !== 'ready' ? (
                      <View style={{ width: THUMB, height: THUMB, borderRadius: 6, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center' }}>
                        <Text style={styles.muted}>{STATUS_TEXT[p.processingStatus]}</Text>
                      </View>
                    ) : (
                      <Image
                        source={imageSource(`/api/photos/${p.id}/variant`, token)}
                        style={{ width: THUMB, height: THUMB, borderRadius: 6, backgroundColor: colors.border }}
                      />
                    )}
                    {isAdmin && p.processingStatus === 'ready' && (
                      <Button
                        title={p.doNotPublish ? 'DNP: on' : 'DNP: off'}
                        variant={p.doNotPublish ? 'danger' : 'secondary'}
                        onPress={() => toggleDoNotPublish(p)}
                      />
                    )}
                  </View>
                ))}
              </View>
            ))}
          </View>
        )
      )}

      {photos.length === 0 && !error && <Text style={styles.muted}>No photos to show.</Text>}
      <Button title="Refresh" variant="secondary" onPress={load} />
    </ScrollView>
  );
}
