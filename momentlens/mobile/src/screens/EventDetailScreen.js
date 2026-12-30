import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import QRCode from 'react-native-qrcode-svg';
import { useAuth } from '../AuthContext';
import { request, ROLE_LABEL } from '../api';
import { Button, ErrorText, Field, styles, colors } from '../ui';

export default function EventDetailScreen({ route, navigation }) {
  const { eventId } = route.params;
  const { token } = useAuth();
  const [event, setEvent] = useState(null);
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [readiness, setReadiness] = useState(null);
  const [newSub, setNewSub] = useState('');
  const [error, setError] = useState('');

  const isAdmin = event?.myRole === 'admin';

  const load = useCallback(async () => {
    try {
      const ev = await request(`/api/events/${eventId}`, { token });
      setEvent(ev);
      if (ev.myRole === 'admin') {
        setMembers(await request(`/api/events/${eventId}/members`, { token }));
        setInvites(await request(`/api/events/${eventId}/invitations`, { token }));
        setReadiness(await request(`/api/events/${eventId}/readiness`, { token }));
      }
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [eventId, token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Runs an Admin action, then reloads. Failures are shown to the user.
  const act = async (fn) => {
    try {
      await fn();
      await load();
    } catch (e) {
      Alert.alert('Action failed', e.message);
    }
  };

  if (!event) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <ErrorText>{error || 'Loading event...'}</ErrorText>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{event.name}</Text>
      <Text style={styles.muted}>
        You are {ROLE_LABEL[event.myRole]} · Album is {event.albumOpen ? 'open' : 'closed'}
      </Text>
      <ErrorText>{error}</ErrorText>

      {event.myRole !== 'admin' && (
        <View style={styles.card}>
          <Text style={styles.h2}>Photos</Text>
          <Button title="Upload photos" onPress={() => navigation.navigate('Upload', { eventId })} />
          {event.myRole === 'guest' && (
            <>
              <Button title="View album" variant="secondary" onPress={() => navigation.navigate('Album', { eventId })} />
              <Text style={styles.muted}>Guest uploads need venue verification (QR code or GPS).</Text>
            </>
          )}
        </View>
      )}

      {isAdmin && (
        <>
          {/* V1-06: manual album control */}
          <View style={styles.card}>
            <Text style={styles.h2}>Album</Text>
            <Text style={styles.text}>Status: {event.albumOpen ? 'Open to Guests' : 'Closed'}</Text>
            <Button
              title={event.albumOpen ? 'Close album' : 'Open album'}
              variant={event.albumOpen ? 'danger' : 'primary'}
              onPress={() =>
                act(async () => {
                  // Opening never waits for AI. Warnings explain what stays hidden.
                  const result = await request(`/api/events/${eventId}/album`, { method: 'POST', token, body: { open: !event.albumOpen } });
                  if (result.albumOpen && result.warnings?.length) Alert.alert('Album opened', result.warnings.join('\n'));
                })
              }
            />
            <Button title="Manage photos and Do Not Publish" variant="secondary" onPress={() => navigation.navigate('Album', { eventId })} />
          </View>

          {/* V2-01: readiness summary before opening (AC7) */}
          {readiness && (
            <View style={styles.card}>
              <Text style={styles.h2}>AI readiness</Text>
              <Text style={styles.text}>
                {readiness.summary.total} photos · {readiness.summary.ready} ready · {readiness.summary.processing + readiness.summary.pending} processing · {readiness.summary.failed} failed · {readiness.summary.doNotPublish} Do Not Publish
              </Text>
              {readiness.warnings.map((w) => (
                <Text key={w} style={{ color: colors.danger }}>{w}</Text>
              ))}
              <Text style={styles.muted}>Photos that are not ready stay hidden. The album never opens automatically.</Text>
            </View>
          )}

          {/* V1-07: venue check-in QR */}
          <View style={styles.card}>
            <Text style={styles.h2}>Venue check-in QR</Text>
            <Text style={styles.muted}>Display this at the venue. Guests scan it to verify their presence before uploading.</Text>
            <View style={{ alignItems: 'center', padding: 8 }}>
              <QRCode value={event.checkinCode} size={160} />
            </View>
            <Text style={[styles.text, { textAlign: 'center' }]}>Code: {event.checkinCode}</Text>
            <Text style={styles.muted}>
              Venue GPS: {event.venue ? `${event.venue.radiusM} m radius` : 'not set'}
            </Text>
          </View>

          {/* V1-03: sub-events */}
          <View style={styles.card}>
            <Text style={styles.h2}>Sub-events</Text>
            {event.subEvents.map((s) => (
              <TextInput
                key={s.id}
                defaultValue={s.name}
                style={styles.input}
                onEndEditing={(e) => {
                  const name = e.nativeEvent.text.trim();
                  if (name && name !== s.name) {
                    act(() => request(`/api/events/${eventId}/sub-events/${s.id}`, { method: 'PATCH', token, body: { name } }));
                  }
                }}
              />
            ))}
            <Field placeholder="New sub-event, e.g. Nikkah" value={newSub} onChangeText={setNewSub} />
            <Button
              title="Add sub-event"
              variant="secondary"
              disabled={!newSub.trim()}
              onPress={() =>
                act(async () => {
                  await request(`/api/events/${eventId}/sub-events`, { method: 'POST', token, body: { name: newSub } });
                  setNewSub('');
                })
              }
            />
          </View>

          {/* V1-04: separate Guest and Photographer invitations */}
          <View style={styles.card}>
            <Text style={styles.h2}>Invitations</Text>
            <View style={styles.row}>
              {['guest', 'photographer'].map((role) => (
                <View key={role} style={{ flex: 1 }}>
                  <Button
                    title={`New ${ROLE_LABEL[role]} code`}
                    variant="secondary"
                    onPress={() => act(() => request(`/api/events/${eventId}/invitations`, { method: 'POST', token, body: { role } }))}
                  />
                </View>
              ))}
            </View>
            {invites.map((inv) => (
              <View key={inv.code} style={styles.row}>
                <Text style={[styles.text, { flex: 1 }]}>
                  {inv.code} · {ROLE_LABEL[inv.role]} {inv.revokedAt ? '(revoked)' : ''}
                </Text>
                {!inv.revokedAt && (
                  <Button
                    title="Revoke"
                    variant="danger"
                    onPress={() => act(() => request(`/api/events/${eventId}/invitations/${inv.code}/revoke`, { method: 'POST', token }))}
                  />
                )}
              </View>
            ))}
          </View>

          {/* V1-05: approval of joining members */}
          <View style={styles.card}>
            <Text style={styles.h2}>Members</Text>
            {members.map((m) => (
              <View key={m.userId} style={styles.row}>
                <Text style={[styles.text, { flex: 1 }]}>
                  {m.name} · {ROLE_LABEL[m.role]} · {m.status === 'approved' ? 'Approved' : 'Pending'}
                </Text>
                {m.status === 'pending' && (
                  <Button
                    title="Approve"
                    onPress={() => act(() => request(`/api/events/${eventId}/members/${m.userId}/approve`, { method: 'POST', token }))}
                  />
                )}
                {m.role !== 'admin' && (
                  <Button
                    title="Remove"
                    variant="danger"
                    onPress={() => act(() => request(`/api/events/${eventId}/members/${m.userId}`, { method: 'DELETE', token }))}
                  />
                )}
              </View>
            ))}
          </View>

          <Text style={[styles.muted, { color: colors.muted }]}>
            Approval: {event.approval === 'auto' ? 'new members join automatically' : 'you approve new members'}
          </Text>
        </>
      )}

      {event.myRole === 'guest' && (
        <Button title="My profile and reference photos" variant="secondary" onPress={() => navigation.navigate('Profile')} />
      )}
    </ScrollView>
  );
}
