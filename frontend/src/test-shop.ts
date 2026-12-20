import type { SeedPerson } from './mock'

/** A small fixed shop for the tests. It is not the sample shop that people load in the app. */
export const TEST_SHOP: SeedPerson[] = [
  { id: 'c001', name: 'Ramesh', name_hi: 'रमेश', description: 'dairy wala', description_hi: 'डेयरी वाला', entries: [[16, 'credit', 200, 'moongphali'], [9, 'credit', 250, 'gud, chai patti']] },
  { id: 'c002', name: 'Ramesh', name_hi: 'रमेश', description: 'bhaiya, B-block', description_hi: 'भैया, बी-ब्लॉक', entries: [[27, 'credit', 800, 'atta, tel'], [21, 'payment', 300, ''], [15, 'credit', 700, 'kambal']] },
  { id: 'c003', name: 'Sunita', name_hi: 'सुनीता', description: 'aunty, 2nd floor', description_hi: 'आंटी, दूसरी मंज़िल', entries: [[10, 'credit', 180, 'doodh, adrak'], [3, 'credit', 120, 'gajak']] },
  { id: 'c004', name: 'Mohan', name_hi: 'मोहन', description: 'chacha, tailor', description_hi: 'चाचा, दर्जी', entries: [[14, 'credit', 350, 'chai patti, cheeni'], [6, 'payment', 350, '']] },
  { id: 'c005', name: 'Priya', name_hi: 'प्रिया', description: 'hostel student', description_hi: 'हॉस्टल वाली', entries: [[6, 'credit', 120, 'cold cream'], [1, 'credit', 60, 'maggi, coffee']] },
  { id: 'c006', name: 'Aslam', name_hi: 'असलम', description: 'rickshaw wala', description_hi: 'रिक्शा वाला', entries: [[19, 'credit', 400, 'mufflers'], [11, 'credit', 240, 'sarson tel']] },
  { id: 'c007', name: 'Geeta', name_hi: 'गीता', description: 'maid, Mehta ji ke ghar', description_hi: 'मेहता जी के घर की कामवाली', entries: [[20, 'credit', 200, 'daal'], [12, 'payment', 200, '']] },
  { id: 'c008', name: 'Vikram', name_hi: 'विक्रम', description: 'gym trainer', description_hi: 'जिम ट्रेनर', entries: [[22, 'credit', 700, 'ghee'], [15, 'payment', 200, ''], [8, 'credit', 450, 'peanut butter']] },
  { id: 'c009', name: 'Kamla', name_hi: 'कमला', description: 'sabzi wali', description_hi: 'सब्ज़ी वाली', entries: [[13, 'credit', 100, 'namak, tel'], [9, 'payment', 100, ''], [2, 'credit', 220, 'chawal']] },
  { id: 'c010', name: 'Imran', name_hi: 'इमरान', description: 'electrician', description_hi: 'इलेक्ट्रीशियन', entries: [[11, 'credit', 150, 'battery, bulb'], [3, 'payment', 150, '']] },
  { id: 'c011', name: 'Pooja', name_hi: 'पूजा', description: 'school teacher', description_hi: 'स्कूल की टीचर', entries: [[28, 'credit', 300, 'atta'], [20, 'credit', 200, 'heater wire']] },
  { id: 'c012', name: 'Deepak', name_hi: 'दीपक', description: 'paas wali dukaan', description_hi: 'बगल की दुकान', entries: [[12, 'credit', 25, 'machis'], [4, 'credit', 50, 'gajak']] },
]
