import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const gender = searchParams.get('gender');
    const venue = searchParams.get('venue');
    const tournamentCategory = searchParams.get('tournamentCategory');

    const settings = await prisma.settings.findUnique({ where: { id: 1 } });
    if (!settings || !settings.registrationOpen) {
      return NextResponse.json({ available: false, message: 'Registration is closed' });
    }
    // Auto-delete registrations older than 10 days
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await prisma.registration.deleteMany({
      where: { createdAt: { lt: tenDaysAgo } }
    });

    if (settings.registrationMode === 'GENDER') {
      if (!gender || (gender !== 'Male' && gender !== 'Female')) {
        return NextResponse.json({ error: 'Invalid gender' }, { status: 400 });
      }
      const count = await prisma.registration.count({ where: { gender, venue: null, tournamentCategory: null, isCombinedTournament: false } });
      const max = gender === 'Male' ? settings.maxMale : settings.maxFemale;
      if (count >= max) {
        return NextResponse.json({ available: false, message: 'Full' });
      }
    } else if (settings.registrationMode === 'VENUE_AND_GENDER') {
      if (!venue || (venue !== settings.venue1Name && venue !== settings.venue2Name)) {
        return NextResponse.json({ error: 'Invalid venue' }, { status: 400 });
      }
      if (!gender || (gender !== 'Male' && gender !== 'Female')) {
        return NextResponse.json({ error: 'Invalid gender' }, { status: 400 });
      }
      const count = await prisma.registration.count({ where: { venue, gender, isCombinedTournament: false } });
      let max = 15;
      if (venue === settings.venue1Name) {
        max = gender === 'Male' ? settings.venue1MaxMale : settings.venue1MaxFemale;
      } else {
        max = gender === 'Male' ? settings.venue2MaxMale : settings.venue2MaxFemale;
      }
      if (count >= max) {
        return NextResponse.json({ available: false, message: 'Full' });
      }
    } else if (settings.registrationMode === 'TOURNAMENT' && tournamentCategory) {
      let tournamentCount = 0;
      if (tournamentCategory === "Mixed Doubles") {
        tournamentCount = await prisma.registration.count({ 
          where: { 
            isCombinedTournament: false,
            OR: [{ tournamentCategory: "Mixed Doubles" }, { playingMixedDoubles: true }] 
          } 
        });
      } else {
        tournamentCount = await prisma.registration.count({ where: { tournamentCategory, isCombinedTournament: false } });
      }
      
      let max = 15;
      if (tournamentCategory === "Men's Doubles") max = settings.mensDoublesMax;
      else if (tournamentCategory === "Women's Doubles") max = settings.womensDoublesMax;
      else if (tournamentCategory === "Mixed Doubles") max = settings.mixedDoublesMax;
      
      if (tournamentCount >= max) {
        return NextResponse.json({ available: false, message: 'Full' });
      }
    } else if (settings.registrationMode === 'COMBINED_TOURNAMENT') {
      const combinedCount = await prisma.registration.count({ where: { isCombinedTournament: true } });
      const max = settings.combinedTournamentMax ?? 32;
      if (combinedCount >= max) {
        return NextResponse.json({ available: false, message: 'Full' });
      }
    }

    return NextResponse.json({ available: true });

  } catch (error) {
    console.error('Check slots error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
