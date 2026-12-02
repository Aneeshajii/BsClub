import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    // Auto-delete registrations older than 10 days
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await prisma.registration.deleteMany({
      where: { createdAt: { lt: tenDaysAgo } }
    });

    let settings = await prisma.settings.findUnique({
      where: { id: 1 }
    });

    if (!settings) {
      settings = await prisma.settings.create({
        data: { id: 1, maxMale: 29, maxFemale: 29, registrationOpen: true, qrCodeImageUrl: '', announcementTitle: '', announcementMessage: '', announcementEnabled: false, registrationMode: 'GENDER', venue1Name: 'Khel Academy, Kazhakuttom (10:00 to 12:00)', venue1MaxMale: 15, venue1MaxFemale: 15, venue2Name: 'Falcon Academy (10:30 to 12:30)', venue2MaxMale: 15, venue2MaxFemale: 15, mensDoublesMax: 15, womensDoublesMax: 15, mixedDoublesMax: 15, combinedTournamentMax: 32 }
      });
    }

    const maleCount = await prisma.registration.count({ where: { gender: 'Male', venue: null, tournamentCategory: null, isCombinedTournament: false } });
    const femaleCount = await prisma.registration.count({ where: { gender: 'Female', venue: null, tournamentCategory: null, isCombinedTournament: false } });
    const venue1MaleCount = await prisma.registration.count({ where: { venue: settings.venue1Name, gender: 'Male', isCombinedTournament: false } });
    const venue1FemaleCount = await prisma.registration.count({ where: { venue: settings.venue1Name, gender: 'Female', isCombinedTournament: false } });
    const venue2MaleCount = await prisma.registration.count({ where: { venue: settings.venue2Name, gender: 'Male', isCombinedTournament: false } });
    const venue2FemaleCount = await prisma.registration.count({ where: { venue: settings.venue2Name, gender: 'Female', isCombinedTournament: false } });
    
    // Tournament counts (isolated from Combined Tournament)
    const mensDoublesCount = await prisma.registration.count({ where: { tournamentCategory: "Men's Doubles", isCombinedTournament: false } });
    const womensDoublesCount = await prisma.registration.count({ where: { tournamentCategory: "Women's Doubles", isCombinedTournament: false } });
    const mixedDoublesCount = await prisma.registration.count({ 
      where: { 
        isCombinedTournament: false,
        OR: [
          { tournamentCategory: "Mixed Doubles" },
          { playingMixedDoubles: true }
        ]
      } 
    });

    // Combined Tournament counts
    const combinedTournamentCount = await prisma.registration.count({ where: { isCombinedTournament: true } });
    const combinedMensCount = await prisma.registration.count({ where: { isCombinedTournament: true, tournamentCategory: "Men's Doubles" } });
    const combinedWomensCount = await prisma.registration.count({ where: { isCombinedTournament: true, tournamentCategory: "Women's Doubles" } });
    const combinedMixedCount = await prisma.registration.count({ where: { isCombinedTournament: true, tournamentCategory: "Mixed Doubles" } });

    const activeModeWhere =
      settings.registrationMode === 'COMBINED_TOURNAMENT'
        ? { isCombinedTournament: true }
        : settings.registrationMode === 'TOURNAMENT'
          ? { tournamentCategory: { not: null }, isCombinedTournament: false }
          : settings.registrationMode === 'VENUE_AND_GENDER'
            ? { venue: { not: null }, isCombinedTournament: false }
            : { venue: null, tournamentCategory: null, isCombinedTournament: false };

    const totalCount = await prisma.registration.count({ where: activeModeWhere });

    const maxMale = settings.maxMale ?? 29;
    const maxFemale = settings.maxFemale ?? 29;
    
    let isVenue1MaleFull = false;
    let isVenue1FemaleFull = false;
    let isVenue2MaleFull = false;
    let isVenue2FemaleFull = false;
    let isMensDoublesFull = false;
    let isWomensDoublesFull = false;
    let isMixedDoublesFull = false;
    let isCombinedTournamentFull = false;

    if (settings.registrationMode === 'VENUE_AND_GENDER') {
      isVenue1MaleFull = venue1MaleCount >= (settings.venue1MaxMale ?? 15);
      isVenue1FemaleFull = venue1FemaleCount >= (settings.venue1MaxFemale ?? 15);
      isVenue2MaleFull = venue2MaleCount >= (settings.venue2MaxMale ?? 15);
      isVenue2FemaleFull = venue2FemaleCount >= (settings.venue2MaxFemale ?? 15);
    } else if (settings.registrationMode === 'TOURNAMENT') {
      isMensDoublesFull = mensDoublesCount >= (settings.mensDoublesMax ?? 15);
      isWomensDoublesFull = womensDoublesCount >= (settings.womensDoublesMax ?? 15);
      isMixedDoublesFull = mixedDoublesCount >= (settings.mixedDoublesMax ?? 15);
    } else if (settings.registrationMode === 'COMBINED_TOURNAMENT') {
      isCombinedTournamentFull = combinedTournamentCount >= (settings.combinedTournamentMax ?? 32);
    }

    const registrationOpen = settings.registrationOpen ?? true;
    
    const isMaleFull = maleCount >= maxMale;
    const isFemaleFull = femaleCount >= maxFemale;

    const isRegistrationFull = settings.registrationMode === 'GENDER' 
        ? (isMaleFull && isFemaleFull) 
        : settings.registrationMode === 'VENUE_AND_GENDER' 
          ? (isVenue1MaleFull && isVenue1FemaleFull && isVenue2MaleFull && isVenue2FemaleFull)
          : settings.registrationMode === 'COMBINED_TOURNAMENT'
            ? isCombinedTournamentFull
            : (isMensDoublesFull && isWomensDoublesFull && isMixedDoublesFull);
        
    const isOpen = registrationOpen && !isRegistrationFull;

    return NextResponse.json({
      settings: {
        ...settings,
        maxMale,
        maxFemale,
        registrationOpen,
        qrCodeImageUrl: settings.qrCodeImageUrl || ''
      },
      counts: {
        male: maleCount,
        female: femaleCount,
        venue1Male: venue1MaleCount,
        venue1Female: venue1FemaleCount,
        venue2Male: venue2MaleCount,
        venue2Female: venue2FemaleCount,
        mensDoubles: mensDoublesCount,
        womensDoubles: womensDoublesCount,
        mixedDoubles: mixedDoublesCount,
        combinedTournament: combinedTournamentCount,
        combinedMens: combinedMensCount,
        combinedWomens: combinedWomensCount,
        combinedMixed: combinedMixedCount,
        total: totalCount
      },
      status: {
        isMaleFull,
        isFemaleFull,
        isVenue1MaleFull,
        isVenue1FemaleFull,
        isVenue2MaleFull,
        isVenue2FemaleFull,
        isMensDoublesFull,
        isWomensDoublesFull,
        isMixedDoublesFull,
        isCombinedTournamentFull,
        isRegistrationFull,
        isOpen
      }
    });
  } catch (error) {
    console.error('Error fetching status:', error);
    return NextResponse.json(
      { error: 'Failed to load status from database' },
      { status: 500 }
    );
  }
}
