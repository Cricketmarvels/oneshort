/** The made-up people, team and match in the reel, and the exact sentences the captain speaks. Nothing here is real. */
export const DEMO = {
  team: "Sector 150 Strikers", match: "Sunday Morning Cricket", ground: "Sector 150 Sports Ground", area: "Sector 150", city: "Noida",
  location: { lat: 28.4336, lng: 77.4787 },
  captain: "Kabir Malhotra",
  feePerPlayer: 650,                      // rupees; the match estimate is this x 11
  // nine teammates + the captain = 10 confirmed of 11
  teammates: [["Rohan Verma", "batsman"], ["Dev Kapoor", "batsman"], ["Imran Sheikh", "wicketkeeper"], ["Sahil Bansal", "all_rounder"], ["Nikhil Rao", "batsman"],
              ["Tushar Jain", "bowler"], ["Manav Gill", "all_rounder"], ["Varun Nair", "batsman"], ["Yash Thakur", "bowler"]],
  // fast bowlers who said they are free near the ground tomorrow morning; the first one accepts
  nearby: ["Arjun Rathore", "Zaid Qureshi", "Pranav Joshi"],
  hindi: "कल सुबह सात बजे नोएडा सेक्टर 150 में एक फास्ट बॉलर चाहिए। छह सौ पचास रुपये मैच फीस है।",
  hindiShort: "कल सुबह एक फास्ट बॉलर चाहिए",
  english: "Find me one fast bowler for tomorrow at seven AM in Noida",
};
